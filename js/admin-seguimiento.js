import { supabase, getUsuario, getPerfil, descargarConstancia } from './supabase.js?v=202612101830'
import { esc, toast, formatFecha, cargando, urlSegura, hoyLima, fmtDia } from './utils.js?v=202612101830'

const SG = { cursos: [], filas: [], consultas: [], certs: new Map(),
  edicion: new Map(), edId: new Map(), pendiente: null }
const SIN_EDICION = '__sin__'
const $ = (id) => document.getElementById(id)

const RESULTADO = {
  en_curso:      ['sp-progreso',   'En curso'],
  aprobado:      ['sp-activo',     'Aprobado'],
  desaprobado:   ['sp-rechazado',  'Desaprobado'],
  falta_trabajo: ['sp-pendiente',  'Falta trabajo'],
}
const TRABAJO = {
  pendiente:   'En revisión',
  revisado:    'Conforme',
  aprobado:    'Conforme',
  desaprobado: 'Observado',
}
const PERFIL_CORTO = { autoridades: 'Autoridades', tecnicos: 'Eq. técnico', civil: 'Soc. civil' }

async function init() {
  const usuario = await getUsuario()
  if (!usuario) return
  const perfil = await getPerfil(usuario.id)
  if (!perfil?.es_admin && !perfil?.es_profesor) return

  const { data: cursos } = await supabase.from('courses').select('id, titulo, orden').order('orden').order('created_at')
  SG.cursos = cursos || []
  $('sg-curso').innerHTML = SG.cursos.length
    ? SG.cursos.map(c => `<option value="${esc(c.id)}">${esc(c.titulo)}</option>`).join('')
    : '<option value="">No hay cursos</option>'
  $('sg-curso').addEventListener('change', () => { $('sg-edicion').value = ''; cargarSeguimiento() })
  $('sg-edicion').addEventListener('change', renderSeguimiento)
  $('sg-filtro').addEventListener('change', renderSeguimiento)
  $('sg-buscar').addEventListener('input', renderSeguimiento)
  $('aviso-constancias').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ir-curso]')
    if (b) irASeguimiento({ courseId: b.dataset.irCurso, edicionId: b.dataset.irEd, porEmitir: true })
  })

  document.addEventListener('admin:ir-seguimiento', (e) => irASeguimiento(e.detail || {}))
  $('sg-csv').addEventListener('click', descargarCSV)
  $('sg-avisos')?.addEventListener('click', excelAvisos)
  $('tabla-seguimiento').addEventListener('click', onClickSeguimiento)

  $('cs-filtro').addEventListener('change', renderConsultas)
  $('lista-consultas').addEventListener('click', onClickConsultas)

  document.addEventListener('admin:tab', (e) => {
    if (e.detail === 'seguimiento') { cargarSeguimiento(); actualizarAlerta() }
    if (e.detail === 'consultas')   cargarConsultas()
  })

  document.addEventListener('admin:trabajo-revisado', () => {
    if ($('panel-seguimiento')?.classList.contains('active')) cargarSeguimiento()
    actualizarAlerta()
  })

  await Promise.all([cargarSeguimiento(), cargarConsultas(), actualizarAlerta()])
}

async function actualizarAlerta() {
  const el = $('aviso-constancias'), badge = $('badge-sg')
  const { data, error } = await supabase.rpc('admin_resumen_ediciones')

  const grupos = error ? [] : (data || []).filter(r => r.por_emitir > 0)
  const total = grupos.reduce((s, r) => s + r.por_emitir, 0)
  if (badge) { badge.textContent = total; badge.hidden = !total }
  if (!el) return
  el.hidden = !total
  if (!total) { el.innerHTML = ''; return }
  el.innerHTML = `
    <i class="fa-solid fa-award ac-ic"></i>
    <div class="ac-cuerpo">
      <div class="ac-txt"><strong>${total} constancia${total === 1 ? '' : 's'} por emitir.</strong>
        ${total === 1 ? 'Un alumno ya aprobó y espera' : 'Alumnos que ya aprobaron y esperan'} su constancia. Elige un curso para verlos:</div>
      <div class="ac-lista">
        ${grupos.map(r => `
          <button type="button" class="ac-item" data-ir-curso="${esc(r.course_id)}" data-ir-ed="${esc(r.edicion_id || SIN_EDICION)}">
            ${esc(r.curso_titulo)} · ${r.edicion_nombre ? esc(r.edicion_nombre) : 'sin edición'}
            <span class="ac-n">${r.por_emitir}</span>
          </button>`).join('')}
      </div>
    </div>`
}

function irASeguimiento({ courseId, edicionId = '', porEmitir = false }) {
  if (!courseId || !SG.cursos.some(c => c.id === courseId)) { toast('No se encontró ese curso en el Seguimiento', 'wa'); return }
  SG.pendiente = { edicionId, porEmitir }
  $('sg-curso').value = courseId
  $('sg-buscar').value = ''
  window.switchTab('seguimiento')
  $('panel-seguimiento')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

async function cargarSeguimiento() {
  const courseId = $('sg-curso').value
  const el = $('tabla-seguimiento')
  if (!courseId) { el.innerHTML = '<div class="empty-state">Crea un curso primero</div>'; return }
  el.innerHTML = '<div class="loading"><i class="fa-solid fa-spinner fa-spin"></i> Calculando avance...</div>'

  await supabase.rpc('admin_finalizar_quizzes_vencidos')
  const { data, error } = await supabase.rpc('admin_seguimiento', { p_course_id: courseId })
  if (error) { el.innerHTML = `<div class="empty-state">Error: ${esc(error.message)}</div>`; return }
  SG.filas = data || []

  const { data: certs } = await supabase
    .from('certificates').select('*').eq('course_id', courseId)
  SG.certs = new Map((certs || []).map(c => [c.user_id, c]))

  const [{ data: mats }, { data: eds }] = await Promise.all([
    supabase.from('enrollments').select('user_id, edicion_id').eq('course_id', courseId),
    supabase.from('ediciones').select('id, nombre, inicio').eq('course_id', courseId).order('inicio', { ascending: false }),
  ])
  const nombreEd = new Map((eds || []).map(e => [e.id, e.nombre]))
  SG.edicion = new Map((mats || []).map(m => [m.user_id, nombreEd.get(m.edicion_id) || '']))
  SG.edId    = new Map((mats || []).map(m => [m.user_id, m.edicion_id || SIN_EDICION]))
  llenarFiltroEdicion(eds || [])

  if (SG.pendiente) {
    const { edicionId, porEmitir } = SG.pendiente
    SG.pendiente = null
    if ([...$('sg-edicion').options].some(o => o.value === edicionId)) $('sg-edicion').value = edicionId
    $('sg-filtro').value = porEmitir ? 'por-emitir' : ''
  }
  renderSeguimiento()
}

function llenarFiltroEdicion(eds) {
  const sel = $('sg-edicion')
  const antes = sel.value
  const haySin = [...SG.edId.values()].includes(SIN_EDICION)
  sel.innerHTML = '<option value="">Todas las ediciones</option>' +
    eds.map(e => `<option value="${esc(e.id)}">Edición ${esc(e.nombre)}</option>`).join('') +
    (haySin ? `<option value="${SIN_EDICION}">Sin edición</option>` : '')
  sel.hidden = !eds.length && !haySin
  sel.value = [...sel.options].some(o => o.value === antes) ? antes : ''
}

function filasFiltradas({ conFiltroConstancia = true } = {}) {
  const ed = $('sg-edicion').value
  const porEmitir = conFiltroConstancia && $('sg-filtro').value === 'por-emitir'
  return SG.filas.filter(f =>
    (!ed || SG.edId.get(f.alumno_id) === ed) &&
    (!porEmitir || (f.resultado === 'aprobado' && !f.certificado)))
}

function barra(n, total) {
  const pct = total ? Math.round(n / total * 100) : 0
  return `<div style="display:flex;align-items:center;gap:6px">
    <div style="flex:1;height:6px;border-radius:99px;background:var(--gray-100);overflow:hidden;min-width:50px">
      <div style="height:100%;width:${pct}%;background:${pct === 100 ? 'var(--verde)' : 'var(--blue)'}"></div>
    </div>
    <span style="font-size:11.5px;color:var(--gray-500);white-space:nowrap">${n}/${total}</span>
  </div>`
}

function renderSeguimiento() {
  const el = $('tabla-seguimiento')
  const q = ($('sg-buscar').value || '').toLowerCase()

  const base = filasFiltradas({ conFiltroConstancia: false })
  const lista = filasFiltradas().filter(f => [f.nombre, f.correo, f.institucion].some(v => (v || '').toLowerCase().includes(q)))

  if (!SG.filas.length) { el.innerHTML = '<div class="empty-state"><i class="fa-solid fa-users"></i>Nadie se ha matriculado en este curso todavía</div>'; return }
  if (!base.length)     { el.innerHTML = '<div class="empty-state"><i class="fa-solid fa-users"></i>Nadie se ha matriculado en esta edición todavía</div>'; return }
  if (!lista.length) {
    el.innerHTML = $('sg-filtro').value === 'por-emitir' && !q
      ? '<div class="empty-state"><i class="fa-solid fa-award"></i>No hay constancias por emitir aquí</div>'
      : '<div class="empty-state">Ningún alumno coincide con la búsqueda</div>'
    return
  }

  const resumen = {
    total: base.length,
    aprobados: base.filter(f => f.resultado === 'aprobado').length,
    desaprobados: base.filter(f => f.resultado === 'desaprobado').length,
    certificados: base.filter(f => f.certificado).length,
    porEmitir: base.filter(f => f.resultado === 'aprobado' && !f.certificado).length,
  }

  el.innerHTML = `
    <div style="padding:10px 16px;font-size:12px;color:var(--gray-500);border-bottom:1px solid var(--border)">
      ${resumen.total} matriculado${resumen.total === 1 ? '' : 's'} ·
      ${resumen.aprobados} aprobado${resumen.aprobados === 1 ? '' : 's'} ·
      ${resumen.desaprobados} desaprobado${resumen.desaprobados === 1 ? '' : 's'} ·
      ${resumen.certificados} con certificado
      ${resumen.porEmitir ? `<span class="sg-por-emitir"><i class="fa-solid fa-award"></i> ${resumen.porEmitir} constancia${resumen.porEmitir === 1 ? '' : 's'} por emitir</span>` : ''}
    </div>
    <table class="admin-table">
    <thead><tr>
      <th>Alumno</th><th>Clases</th><th>Exámenes</th><th>Promedio</th>
      <th>Resultado</th><th>Trabajo</th><th>Edición e intento</th><th class="sg-th-2l" title="Lo último que hizo en este curso: abrir o avanzar una clase, rendir un examen o enviar el trabajo">Actividad en el curso</th><th>Certificado</th>
    </tr></thead>
    <tbody>
    ${lista.map(f => {
      let [pill, txt] = RESULTADO[f.resultado] || ['sp-inactivo', f.resultado || '—']

      if (f.resultado === 'falta_trabajo' && f.trabajo_estado === 'pendiente')   [pill, txt] = ['sp-progreso', 'Trabajo por revisar']
      if (f.resultado === 'falta_trabajo' && f.trabajo_estado === 'desaprobado') [pill, txt] = ['sp-pendiente', 'Trabajo observado']
      const prom = f.total_quizzes ? (f.promedio ?? 0) : null
      const trabajo = f.trabajo_estado
        ? `${esc(TRABAJO[f.trabajo_estado] || f.trabajo_estado)}${f.trabajo_enlace ? ` · <a href="${esc(urlSegura(f.trabajo_enlace))}" target="_blank" rel="noopener">abrir</a>` : ''}
           <div style="margin-top:4px"><button class="act-btn ${f.trabajo_estado === 'pendiente' ? 'ab-activar' : 'ab-nota'}" data-sg="revisar" data-id="${esc(f.alumno_id)}" style="padding:3px 8px">
             <i class="fa-solid fa-pen"></i> ${f.trabajo_estado === 'pendiente' ? 'Revisar' : 'Cambiar'}</button></div>`
        : '<span style="color:var(--muted)">—</span>'
      const emitida = SG.certs.get(f.alumno_id)
      const cert = f.certificado
        ? `<span class="sp sp-activo"><i class="fa-solid fa-award"></i> Emitido</span>
           ${emitida?.codigo_verificacion ? `<div class="sg-cod">${esc(emitida.codigo_verificacion)}</div>` : ''}
           <div class="act-btns sg-const">
             <button class="act-btn ab-ver" data-sg="descargar" data-id="${esc(f.alumno_id)}" title="Descargar la constancia en PDF"><i class="fa-solid fa-download"></i> Descargar</button>
             <button class="act-btn ab-nota" data-sg="actualizar" data-id="${esc(f.alumno_id)}" title="Vuelve a tomar el nombre del perfil del alumno. Se mantienen el código y las fechas."><i class="fa-solid fa-rotate"></i> Actualizar datos</button>
           </div>`
        : f.resultado === 'aprobado'
          ? `<button class="act-btn ab-activar" data-sg="emitir" data-id="${esc(f.alumno_id)}"><i class="fa-solid fa-award"></i> Emitir</button>`
          : '<span style="color:var(--muted);font-size:12px">—</span>'
      return `
      <tr>
        <td>
          <strong>${esc(f.nombre) || '—'}</strong>
          <div style="font-size:11px;color:var(--muted)">${esc(f.correo)}</div>
          <div style="font-size:11px;color:var(--muted)">${esc(PERFIL_CORTO[f.perfil] || f.perfil || '')}${f.institucion ? ' · ' + esc(f.institucion) : ''}</div>
        </td>
        <td>${barra(f.clases_completadas, f.total_clases)}</td>
        <td>${f.total_quizzes ? barra(f.quizzes_rendidos, f.total_quizzes) : '<span style="color:var(--muted);font-size:12px">Sin exámenes</span>'}</td>
        <td style="font-weight:600;color:${prom === null ? 'var(--muted)' : prom >= 12 ? 'var(--verde)' : 'var(--red)'}">${prom === null ? '—' : prom + '/20'}</td>
        <td><span class="sp ${pill}">${esc(txt)}</span></td>
        <td style="font-size:12px">${trabajo}</td>
        <td style="font-size:12px">
          ${SG.edicion?.get(f.alumno_id) ? `<div style="font-weight:600">${esc(SG.edicion.get(f.alumno_id))}</div>` : ''}
          Intento ${f.intento}
          ${f.intentos_previos ? `<button class="act-btn ab-ver" data-sg="historial" data-id="${esc(f.alumno_id)}" style="margin-left:4px;padding:2px 7px" title="Ver intentos anteriores"><i class="fa-solid fa-clock-rotate-left"></i> ${f.intentos_previos}</button>` : ''}
        </td>
        <td style="font-size:12px;color:var(--muted)">${actividadCurso(f)}</td>
        <td>${cert}</td>
      </tr>`
    }).join('')}
    </tbody>
  </table>`
}

async function onClickSeguimiento(e) {
  const b = e.target.closest('[data-sg]')
  if (!b) return
  const courseId = $('sg-curso').value
  const fila = SG.filas.find(f => f.alumno_id === b.dataset.id)
  if (!fila) return

  if (b.dataset.sg === 'revisar') {
    window.revisarTrabajoDe?.(fila.alumno_id, courseId)
    return
  }

  if (b.dataset.sg === 'descargar') {
    const restaurar = cargando(b, 'Preparando...')
    const { error } = await descargarConstancia(courseId, fila.alumno_id)
    restaurar()
    if (error) toast(error, 'wa', 7000)
    return
  }

  if (b.dataset.sg === 'emitir' || b.dataset.sg === 'actualizar') {
    const actualizar = b.dataset.sg === 'actualizar'
    const { data: comoSale } = await supabase.rpc('nombre_constancia', { p_nombre: fila.nombre || '' })
    const nombreNuevo = comoSale || fila.nombre || fila.correo
    const pregunta = actualizar
      ? `¿Actualizar los datos de esta constancia?\n\nNombre que tiene hoy: ${SG.certs.get(fila.alumno_id)?.nombre_alumno || '—'}\nNombre que quedará: ${nombreNuevo}\n\nSe mantienen el código y las fechas. El nombre se toma del perfil del alumno.`
      : `¿Emitir la constancia?\n\nNombre que saldrá: ${nombreNuevo}\nCurso: ${$('sg-curso').selectedOptions[0]?.textContent}\nPromedio: ${fila.promedio ?? '—'}/20\n\nRevisa que el nombre esté bien escrito. Si tiene un error, pide al alumno que lo corrija en su perfil antes de emitir.`
    if (!confirm(pregunta)) return
    const restaurar = cargando(b, actualizar ? 'Actualizando...' : 'Emitiendo...')
    const { data, error } = await supabase.rpc('emitir_certificado', { p_user_id: fila.alumno_id, p_course_id: courseId })
    restaurar()
    if (error) { toast('No se pudo emitir: ' + error.message, 'wa', 7000); return }
    toast(data || 'Certificado emitido', String(data || '').startsWith('APROBADO') ? 'ok' : 'wa', 7000)
    await Promise.all([cargarSeguimiento(), actualizarAlerta()])
  }

  if (b.dataset.sg === 'historial') {
    const { data, error } = await supabase
      .from('historial_intentos')
      .select('*, ediciones(nombre)')
      .eq('user_id', fila.alumno_id).eq('course_id', courseId)
      .order('intento')
    if (error) { toast('No se pudo cargar el historial: ' + error.message, 'wa'); return }
    const RES_HIST = { desaprobado: 'desaprobado', no_culmino: 'no culminó' }
    const lineas = (data || []).map(h =>

      `Intento ${h.intento}${(h.ediciones?.nombre || h.edicion_nombre) ? ` · edición ${h.ediciones?.nombre || h.edicion_nombre}` : ''} ` +
      `(${formatFecha(h.inicio)} → ${formatFecha(h.fin)}): ` +
      `${h.clases_completadas}/${h.total_clases} clases, ${h.quizzes_rendidos}/${h.total_quizzes} exámenes, ` +
      `promedio ${h.promedio ?? 0}/20 · ${RES_HIST[h.resultado] || h.resultado}`)
    alert(`Intentos anteriores de ${fila.nombre || fila.correo}:\n\n` + (lineas.join('\n') || 'Sin registros'))
  }
}

function actividadCurso(f) {
  if (!('actividad_curso' in f)) return formatFecha(f.ultima_actividad)
  return f.actividad_curso ? formatFecha(f.actividad_curso) : '—'
}

function descargarCSV() {

  const filasCSV = filasFiltradas()
  if (!filasCSV.length) { toast('No hay datos para descargar'); return }
  const edSel = $('sg-edicion').value ? ' - ' + $('sg-edicion').selectedOptions[0]?.textContent : ''
  const curso = ($('sg-curso').selectedOptions[0]?.textContent || 'curso').slice(0, 60) + edSel
  const num = (v) => v === null || v === undefined ? '' : String(v).replace('.', ',')
  const cab = ['Alumno', 'Correo', 'Perfil', 'Institución', 'Clases completadas', 'Total clases',
    'Exámenes rendidos', 'Total exámenes', 'Promedio', 'Resultado', 'Trabajo final', 'Edición', 'Intento',
    'Intentos previos', 'Certificado', 'Matriculado el', 'Última actividad en el curso']
  const filas = filasCSV.map(f => [
    f.nombre, f.correo, PERFIL_CORTO[f.perfil] || f.perfil, f.institucion,
    f.clases_completadas, f.total_clases, f.quizzes_rendidos, f.total_quizzes,
    f.total_quizzes ? num(f.promedio ?? 0) : '', (RESULTADO[f.resultado] || [, f.resultado])[1],
    TRABAJO[f.trabajo_estado] || '', SG.edicion?.get(f.alumno_id) || '', f.intento, f.intentos_previos, f.certificado ? 'Sí' : 'No',
    formatFecha(f.fecha_matricula), actividadCurso(f),
  ])
  const celda = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const csv = '﻿' + [cab, ...filas].map(r => r.map(celda).join(';')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  a.download = `Seguimiento - ${curso.replace(/[\\/:*?"<>|]/g, '')} - ${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

const URL_AULA = 'https://promovilidad-mtc.github.io/aula-virtual/'
const AV = { inactivo: 7, cierre: 7, sinEmpezar: 3, empieza: 3 }
const diasEntre = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5)
const diaLima = (iso) => iso ? new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Lima' }) : ''
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`

const TIPOS_AVISO = [
  ['Empieza pronto',      'Su edición empieza en los próximos 3 días.',                          'Tu curso empieza pronto'],
  ['Desaprobado',         'Rindió todo y no llegó a 12; puede volver a dar el curso hasta el cierre.', 'Aún puedes aprobar tu curso'],
  ['Cierre próximo',      'Faltan 7 días o menos para el cierre de su edición y no ha aprobado.',  'Tu curso cierra pronto'],
  ['Falta trabajo final', 'Terminó las clases y los exámenes, pero no envió el trabajo final.',    'Solo te falta el trabajo final'],
  ['Trabajo observado',   'El profesor observó su trabajo final y debe reenviarlo.',              'Tu trabajo final tiene observaciones'],
  ['Sin empezar',         'Su edición empezó hace 3 días o más y no ha completado ninguna clase.', 'Aún no empiezas tu curso'],
  ['Inactivo',            'No avanza en el curso hace 7 días o más.',                              'Te esperamos en tu curso'],
]

function avisoDe(f, curso, ed, hoy) {
  const cierre = ed ? fmtDia(ed.cierre) : ''
  const nomEd  = ed ? ` (edición ${ed.nombre})` : ''
  const faltanClases = Math.max(0, (f.total_clases || 0) - (f.clases_completadas || 0))
  const faltanEx     = Math.max(0, (f.total_quizzes || 0) - (f.quizzes_rendidos || 0))
  const ultima  = diaLima(f.actividad_curso)
  const ref     = ultima || [diaLima(f.fecha_matricula), ed?.inicio].filter(Boolean).sort().pop() || ''
  const sinAct  = ref ? Math.max(0, diasEntre(ref, hoy)) : null
  const paraCierre = ed ? diasEntre(hoy, ed.cierre) : null
  const motivos = []

  if (ed && hoy < ed.inicio) {
    const d = diasEntre(hoy, ed.inicio)
    if (d > AV.empieza) return null
    motivos.push(['Empieza pronto', `Empieza el ${fmtDia(ed.inicio)}`,
      `Tu curso «${curso}»${nomEd} empieza el ${fmtDia(ed.inicio)}. Desde ese día podrás ver las clases en el Aula Virtual: ${URL_AULA}`])
  } else {
    if (f.resultado === 'falta_trabajo' && f.trabajo_estado === 'pendiente') return null
    if (f.resultado === 'desaprobado') motivos.push(['Desaprobado', `Promedio ${f.promedio ?? 0}/20`,
      `Tu promedio en «${curso}» fue ${f.promedio ?? 0}/20 y se necesita 12 para aprobar. ${cierre ? `Hasta el ${cierre} puedes` : 'Puedes'} volver a dar el curso desde el Aula Virtual: ${URL_AULA}`])
    if (paraCierre !== null && paraCierre <= AV.cierre && f.resultado !== 'desaprobado') {
      const falta = [faltanClases && plural(faltanClases, 'clase', 'clases'), faltanEx && plural(faltanEx, 'examen', 'exámenes'),
        f.resultado === 'falta_trabajo' && !f.trabajo_estado && 'enviar el trabajo final',
        f.trabajo_estado === 'desaprobado' && 'corregir y reenviar el trabajo final'].filter(Boolean)
      const cuando = paraCierre === 0 ? 'hoy' : paraCierre === 1 ? 'mañana' : `en ${paraCierre} días`
      motivos.push(['Cierre próximo', `Cierra ${cuando} (${cierre})`,
        `El curso «${curso}»${nomEd} cierra ${cuando}, el ${cierre}.${falta.length ? ` Te falta: ${falta.join(', ')}.` : ''} Si no lo terminas antes del cierre perderás el acceso. Continúa aquí: ${URL_AULA}`])
    }
    if (f.resultado === 'falta_trabajo' && !f.trabajo_estado) motivos.push(['Falta trabajo final', 'No envió el trabajo final',
      `Ya terminaste las clases y los exámenes de «${curso}». Solo te falta enviar tu trabajo final (enlace de Drive) desde el Aula Virtual para aprobar${cierre ? `. Tienes hasta el ${cierre}` : ''}: ${URL_AULA}`])
    if (f.trabajo_estado === 'desaprobado') motivos.push(['Trabajo observado', 'Trabajo final observado',
      `El profesor dejó observaciones en tu trabajo final de «${curso}». Revísalas y vuelve a enviarlo desde el Aula Virtual${cierre ? ` antes del ${cierre}` : ''}: ${URL_AULA}`])
    if (!f.clases_completadas && sinAct !== null && sinAct >= AV.sinEmpezar) motivos.push(['Sin empezar', 'Ninguna clase completada',
      `Te matriculaste en «${curso}»${nomEd}, pero aún no empiezas. ${cierre ? `Tienes hasta el ${cierre} para terminarlo. ` : ''}Empieza aquí: ${URL_AULA}`])
    else if (f.resultado === 'en_curso' && sinAct !== null && sinAct >= AV.inactivo) motivos.push(['Inactivo', `${sinAct} días sin avanzar`,
      `Hace ${sinAct} días que no avanzas en «${curso}». Llevas ${f.clases_completadas} de ${plural(f.total_clases, 'clase', 'clases')}.${cierre ? ` El curso cierra el ${cierre}.` : ''} Continúa aquí: ${URL_AULA}`])
  }
  if (!motivos.length) return null

  motivos.sort((a, b) => TIPOS_AVISO.findIndex(t => t[0] === a[0]) - TIPOS_AVISO.findIndex(t => t[0] === b[0]))
  const [tipo, , mensaje] = motivos[0]
  return { tipo, mensaje, asunto: TIPOS_AVISO.find(t => t[0] === tipo)[2] + ' - PROMOVILIDAD',
           detalle: motivos.map(m => m[1]).join(' · '), sinAct, paraCierre, ultima }
}

async function excelAvisos(e) {
  const restaurar = cargando(e.currentTarget, 'Preparando...')
  try {
    const hoy = hoyLima()
    await supabase.rpc('admin_finalizar_quizzes_vencidos')
    const [r1, r2, r3, r4] = await Promise.all([
      supabase.from('courses').select('id, titulo, activo').order('orden').order('created_at'),
      supabase.from('ediciones').select('id, course_id, nombre, inicio, cierre, cerrada'),
      supabase.from('enrollments').select('user_id, course_id, edicion_id'),
      supabase.from('profiles').select('id, estado, es_admin, es_profesor'),
    ])
    const err = r1.error || r2.error || r3.error || r4.error
    if (err) throw err
    const edPor   = new Map((r2.data || []).map(x => [x.id, x]))
    const matPor  = new Map((r3.data || []).map(m => [m.user_id + '|' + m.course_id, m]))
    const perfPor = new Map((r4.data || []).map(p => [p.id, p]))

    const filas = []
    for (const c of (r1.data || []).filter(c => c.activo)) {
      const { data, error } = await supabase.rpc('admin_seguimiento', { p_course_id: c.id })
      if (error) throw error
      for (const f of data || []) {
        const p = perfPor.get(f.alumno_id)
        if (!p || p.estado !== 'activo' || p.es_admin || p.es_profesor) continue
        if (f.resultado === 'aprobado') continue
        const m  = matPor.get(f.alumno_id + '|' + c.id)
        const ed = m?.edicion_id ? edPor.get(m.edicion_id) : null
        if (m?.edicion_id && !ed) continue
        if (ed && (ed.cerrada || hoy > ed.cierre)) continue
        const a = avisoDe(f, c.titulo, ed, hoy)
        if (!a) continue
        filas.push({
          'Correo': f.correo, 'Nombre': f.nombre || '', 'Curso': c.titulo, 'Edición': ed?.nombre || '',
          'Tipo de aviso': a.tipo, 'Asunto sugerido': a.asunto, 'Mensaje sugerido': a.mensaje, 'Detalle': a.detalle,
          'Inicio': ed ? fmtDia(ed.inicio) : '', 'Cierre': ed ? fmtDia(ed.cierre) : '',
          'Días para el cierre': a.paraCierre ?? '',
          'Clases': `${f.clases_completadas}/${f.total_clases}`,
          'Exámenes': f.total_quizzes ? `${f.quizzes_rendidos}/${f.total_quizzes}` : 'Sin exámenes',
          'Promedio': f.total_quizzes ? Number(f.promedio ?? 0) : '',
          'Resultado': (RESULTADO[f.resultado] || [, f.resultado])[1],
          'Trabajo final': TRABAJO[f.trabajo_estado] || '',
          'Última actividad en el curso': a.ultima ? fmtDia(a.ultima) : 'Nunca',
          'Días sin actividad': a.sinAct ?? '',
          'Institución': f.institucion || '', 'Perfil': PERFIL_CORTO[f.perfil] || f.perfil || '',
        })
      }
    }
    if (!filas.length) { toast('Hoy nadie necesita un aviso: todos están al día.', 'ok', 6000); return }
    filas.sort((a, b) => TIPOS_AVISO.findIndex(t => t[0] === a['Tipo de aviso']) - TIPOS_AVISO.findIndex(t => t[0] === b['Tipo de aviso'])
      || a['Curso'].localeCompare(b['Curso']) || a['Nombre'].localeCompare(b['Nombre']))

    const XLSX = await import('../vendor/sheetjs-0.20.3/xlsx.mjs')
    const libro = XLSX.utils.book_new()
    const hoja = XLSX.utils.json_to_sheet(filas)
    hoja['!cols'] = Object.keys(filas[0]).map(k => ({ wch: { 'Correo': 30, 'Nombre': 30, 'Curso': 36, 'Mensaje sugerido': 80, 'Asunto sugerido': 38, 'Detalle': 36, 'Institución': 28 }[k] || 14 }))
    hoja['!autofilter'] = { ref: hoja['!ref'] }
    XLSX.utils.book_append_sheet(libro, hoja, 'Avisos')
    const conteo = TIPOS_AVISO.map(t => [t[0], t[1], filas.filter(f => f['Tipo de aviso'] === t[0]).length])
    const leyenda = XLSX.utils.aoa_to_sheet([
      ['Avisos del Aula Virtual PROMOVILIDAD', '', ''],
      [`Generado el ${fmtDia(hoy)}. Una fila por alumno y curso, con el aviso más importante (en "Detalle" están todos sus motivos).`, '', ''],
      ['Solo cuentas activas, sin aprobar y con su edición abierta o por empezar. No incluye a quien espera la revisión de su trabajo final.', '', ''],
      [],
      ['Tipo de aviso', 'Cuándo se incluye', 'Alumnos'],
      ...conteo,
      [],
      ['Total', '', filas.length],
    ])
    leyenda['!cols'] = [{ wch: 22 }, { wch: 80 }, { wch: 10 }]
    XLSX.utils.book_append_sheet(libro, leyenda, 'Leyenda')
    XLSX.writeFile(libro, `Avisos Aula PROMOVILIDAD ${hoy}.xlsx`)
    toast(`Excel de avisos listo: ${plural(filas.length, 'alumno', 'alumnos')}.`, 'ok', 5000)
  } catch (err) {
    toast('No se pudo preparar el Excel de avisos: ' + (err?.message || err), 'wa', 7000)
  } finally {
    restaurar()
  }
}

async function cargarConsultas() {
  const { data, error } = await supabase
    .from('consultations')
    .select('*, profiles(full_name, email), classes(titulo, modules(titulo, courses(titulo))), courses(titulo)')
    .order('created_at', { ascending: false })
  if (error) { $('lista-consultas').innerHTML = `<div class="empty-state">Error: ${esc(error.message)}</div>`; return }
  SG.consultas = data || []
  const pendientes = SG.consultas.filter(c => !c.respondida).length
  if ($('badge-cons'))     { $('badge-cons').textContent = pendientes; $('badge-cons').hidden = !pendientes }
  if ($('stat-consultas')) $('stat-consultas').textContent = pendientes
  renderConsultas()
}

function renderConsultas() {
  const el = $('lista-consultas')
  const soloPend = $('cs-filtro').value === 'pendientes'
  const lista = SG.consultas.filter(c => !soloPend || !c.respondida)
  if (!lista.length) {
    el.innerHTML = `<div class="empty-state"><i class="fa-solid fa-comments"></i>${soloPend ? 'No hay consultas sin responder' : 'Todavía no hay consultas'}</div>`
    return
  }
  el.innerHTML = `<ul class="ed-list">${lista.map(c => {
    const cl = c.classes, mod = cl?.modules, cur = mod?.courses || c.courses
    return `
    <li class="ed-item" style="align-items:flex-start;flex-direction:column;gap:8px">
      <div style="display:flex;justify-content:space-between;width:100%;gap:10px;flex-wrap:wrap">
        <div>
          <strong style="font-size:13px">${esc(c.profiles?.full_name) || esc(c.profiles?.email) || 'Alumno'}</strong>
          <span style="font-size:11.5px;color:var(--muted)"> · ${esc(c.profiles?.email)}</span>
          <div style="font-size:11.5px;color:var(--muted);margin-top:2px">
            ${cl ? `${esc(cur?.titulo || '')} › ${esc(mod?.titulo || '')} › <strong>${esc(cl.titulo || '')}</strong>`
                 : `${esc(cur?.titulo || '')} › <strong>Consulta general del curso</strong>`}
          </div>
        </div>
        <div style="font-size:11.5px;color:var(--muted)">
          ${formatFecha(c.created_at)}
          ${c.respondida ? '<span class="sp sp-activo" style="margin-left:6px">Respondida</span>' : '<span class="sp sp-pendiente" style="margin-left:6px">Sin responder</span>'}
        </div>
      </div>
      <div style="font-size:13px;line-height:1.55;background:var(--gray-50);border:1px solid var(--border);border-radius:var(--r-sm);padding:9px 12px;width:100%;box-sizing:border-box;white-space:pre-line">${esc(c.pregunta)}</div>
      <div style="width:100%" data-caja="${esc(c.id)}">
        ${c.respondida ? `
          <div style="font-size:12.5px;line-height:1.55;border-left:3px solid var(--verde);padding:4px 10px;white-space:pre-line">${esc(c.respuesta)}</div>
          <div style="font-size:11px;color:var(--muted);margin:4px 0 0 13px">Respondida el ${formatFecha(c.respondida_at)} ·
            <button class="ed-back" data-cs="editar" data-id="${esc(c.id)}" style="margin:0">Editar respuesta</button></div>`
        : formRespuesta(c)}
      </div>
    </li>`
  }).join('')}</ul>`
}

function formRespuesta(c) {
  return `
    <textarea class="cs-resp" rows="3" maxlength="3000" placeholder="Escribe tu respuesta para el alumno..."
      style="width:100%;box-sizing:border-box;padding:9px 12px;border:1px solid var(--border-hi);border-radius:var(--r-sm);font-family:var(--font);font-size:13px;resize:vertical">${esc(c.respuesta || '')}</textarea>
    <div style="text-align:right;margin-top:6px">
      <button class="act-btn ab-activar" data-cs="responder" data-id="${esc(c.id)}"><i class="fa-solid fa-paper-plane"></i> Enviar respuesta</button>
    </div>`
}

async function onClickConsultas(e) {
  const b = e.target.closest('[data-cs]')
  if (!b) return
  const c = SG.consultas.find(x => x.id === b.dataset.id)
  if (!c) return
  const caja = document.querySelector(`[data-caja="${CSS.escape(c.id)}"]`)

  if (b.dataset.cs === 'editar') {
    caja.innerHTML = formRespuesta(c)
    caja.querySelector('.cs-resp').focus()
    return
  }
  if (b.dataset.cs === 'responder') {
    const txt = caja.querySelector('.cs-resp').value.trim()
    if (!txt) { toast('Escribe la respuesta', 'wa'); return }
    const restaurar = cargando(b, 'Enviando...')
    const { error } = await supabase.from('consultations')
      .update({ respuesta: txt, respondida: true, respondida_at: new Date().toISOString() })
      .eq('id', c.id)
    restaurar()
    if (error) { toast('No se pudo enviar: ' + error.message, 'wa', 6000); return }
    toast(c.class_id ? 'Respuesta enviada. El alumno la verá en la clase y en su campanita.'
                     : 'Respuesta enviada. El alumno la verá en la página del curso y en su campanita.', 'ok', 5000)
    await cargarConsultas()
  }
}

init()
