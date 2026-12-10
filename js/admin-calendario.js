import { supabase, getUsuario, getPerfil } from './supabase.js?v=202612101830'
import { esc, toast, cargando, fmtDia, hoyLima } from './utils.js?v=202612101830'
import {
  TIPOS_CRONO, tipoCrono, hhmm, horasTexto, enlaceOk, htmlMes, diaTexto, ordenEventos,
} from './calendario.js?v=202612101830'

const $ = (id) => document.getElementById(id)
const CAL = {
  anio: 0, mes: 0, sel: '',
  ediciones: [], items: [], cursos: new Map(), modulos: new Map(),
  filtroCurso: '', filtroEd: '', conFechas: true,
  guardar: null, borrar: null, sucio: false, cargado: false,
}

function msgError(error) {
  if (!error) return ''
  if (error.code === '42501' || /row-level security|permission denied/i.test(error.message)) return 'No tienes permiso para hacer este cambio.'
  if (/hora_fin|enlace_grabacion|descripcion/i.test(error.message || '')) return 'la base de datos no está actualizada.'
  if (/course_id|edicion_id.*null|not-null/i.test(error.message || '')) return 'la base de datos no está actualizada.'
  return error.message
}

async function initCalendario() {
  const usuario = await getUsuario()
  if (!usuario) return
  const perfil = await getPerfil(usuario.id)
  if (!perfil?.es_admin && !perfil?.es_profesor) return

  const hoy = hoyLima()
  CAL.anio = +hoy.slice(0, 4); CAL.mes = +hoy.slice(5, 7) - 1; CAL.sel = hoy

  $('panel-calendario').addEventListener('click', onClick)
  $('panel-calendario').addEventListener('change', onChange)
  $('mc-cancelar').addEventListener('click', () => cerrarModal())
  $('mc-guardar').addEventListener('click', async (e) => {
    if (!CAL.guardar) return
    const restaurar = cargando(e.currentTarget, 'Guardando...')
    const ok = await CAL.guardar()
    restaurar()
    if (ok) cerrarModal(true)
  })
  $('mc-borrar').addEventListener('click', async () => {
    if (CAL.borrar && await CAL.borrar()) cerrarModal(true)
  })
  $('mc-form').addEventListener('input',  () => { CAL.sucio = true })
  $('mc-form').addEventListener('change', () => { CAL.sucio = true })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('modal-cal').classList.contains('open')) cerrarModal()
  })
  document.addEventListener('admin:tab', (e) => { if (e.detail === 'calendario') cargar() })
}

async function cargar() {
  if (!CAL.cargado) $('cal-admin').innerHTML = '<div class="loading"><i class="fa-solid fa-spinner fa-spin"></i> Cargando calendario...</div>'
  const [{ data: eds, error: e1 }, { data: items, error: e2 }, { data: cursos, error: e3 }] = await Promise.all([
    supabase.from('ediciones').select('id, course_id, nombre, inscripcion_desde, inscripcion_hasta, inicio, cierre'),
    supabase.from('cronograma').select('*'),
    supabase.from('courses').select('id, titulo, orden, activo').order('orden').order('created_at'),
  ])
  if (e1 || e2 || e3) {
    $('cal-admin').innerHTML = `<div class="empty-state">No se pudo cargar el calendario: ${esc(msgError(e1 || e2 || e3))}</div>`
    return
  }
  CAL.ediciones = eds || []
  CAL.items = items || []

  CAL.cursos = new Map((cursos || []).map((c, i) => [c.id, { ...c, color: i % 6 }]))
  CAL.cargado = true
  render()
}

const edPorId = (id) => CAL.ediciones.find(e => e.id === id)
const cursoDe = (ed) => CAL.cursos.get(ed?.course_id)

function pasaFiltro(ed) {
  if (!ed) return false
  if (CAL.filtroCurso && ed.course_id !== CAL.filtroCurso) return false
  if (CAL.filtroEd && ed.nombre.trim().toUpperCase() !== CAL.filtroEd) return false
  return true
}

function eventos() {
  const evs = []
  for (const x of CAL.items) {
    if (x.edicion_id) {
      const ed = edPorId(x.edicion_id)
      if (!pasaFiltro(ed)) continue
      const c = cursoDe(ed)
      evs.push({ ...x, id: 'k:' + x.id, crono: x, color: c?.color ?? 0, curso: c?.titulo, edicion: ed.nombre })
    } else if (x.course_id) {
      if (CAL.filtroCurso && x.course_id !== CAL.filtroCurso) continue
      const c = CAL.cursos.get(x.course_id)
      evs.push({ ...x, id: 'k:' + x.id, crono: x, color: c?.color ?? 0, curso: c?.titulo, edicion: '' })
    } else {
      evs.push({ ...x, id: 'k:' + x.id, crono: x, color: 'g', curso: 'Aviso general', edicion: '', general: true })
    }
  }
  if (CAL.conFechas) {
    for (const ed of CAL.ediciones) {
      if (!pasaFiltro(ed)) continue
      const c = cursoDe(ed)
      const base = { auto: true, color: c?.color ?? 0, curso: c?.titulo, edicion: ed.nombre, ed }
      evs.push({ ...base, id: 'i:' + ed.id, fecha: ed.inicio, titulo: `Inicia ${ed.nombre}`, marca: 'Inicio del curso' })
      evs.push({ ...base, id: 'c:' + ed.id, fecha: ed.cierre, titulo: `Cierra ${ed.nombre}`, marca: 'Cierre del curso' })
      evs.push({ ...base, id: 'a:' + ed.id, fecha: ed.inscripcion_desde, titulo: `Inscripción ${ed.nombre}`, marca: 'Abre la inscripción' })
      if (ed.inscripcion_hasta !== ed.inscripcion_desde) {
        evs.push({ ...base, id: 'h:' + ed.id, fecha: ed.inscripcion_hasta, titulo: `Fin inscripción ${ed.nombre}`, marca: 'Último día de inscripción' })
      }
    }
  }
  return evs
}

function render() {
  const evs = eventos()
  CAL.evs = evs
  const nombres = [...new Map(CAL.ediciones.map(e => [e.nombre.trim().toUpperCase(), e.nombre.trim()])).entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
  const cursos = [...CAL.cursos.values()]
  const conEd = new Set(CAL.ediciones.map(e => e.course_id))
  const hoy = hoyLima()

  $('cal-admin').innerHTML = `
    <div class="ed-toolbar">
      <div>
        <h3>Calendario</h3>
        <div class="ed-sub">Sesiones en vivo, fechas límite y avisos de todas las ediciones. Haz clic en un día para ver lo que hay y agregar una actividad. Cada alumno ve solo lo de su edición. Horas de Lima.</div>
      </div>
      <button class="btn btn-sm btn-grad" data-cal="nueva"><i class="fa-solid fa-plus"></i> Nueva actividad</button>
    </div>
    <div class="cal-filtros">
      <select class="search-input" id="cal-f-curso" aria-label="Curso">
        <option value="">Todos los cursos</option>
        ${cursos.filter(c => conEd.has(c.id) || CAL.items.some(x => x.course_id === c.id)).map(c => `<option value="${esc(c.id)}" ${CAL.filtroCurso === c.id ? 'selected' : ''}>${esc(c.titulo)}</option>`).join('')}
      </select>
      <select class="search-input" id="cal-f-ed" aria-label="Edición">
        <option value="">Todas las ediciones</option>
        ${nombres.map(([k, n]) => `<option value="${esc(k)}" ${CAL.filtroEd === k ? 'selected' : ''}>Edición ${esc(n)}</option>`).join('')}
      </select>
      <label class="cal-chk"><input type="checkbox" id="cal-f-fechas" ${CAL.conFechas ? 'checked' : ''}/> Fechas de las ediciones</label>
    </div>
    <div class="cal-leyenda">
      ${cursos.filter(c => conEd.has(c.id) || CAL.items.some(x => x.course_id === c.id)).map(c => `<span><i class="cal-punto cal-c${c.color}"></i>${esc(c.titulo)}</span>`).join('')}
      <span><i class="cal-punto cal-cg"></i>Aviso general</span>
      ${CAL.conFechas ? '<span><i class="cal-punto cal-auto"></i>Fechas de la edición</span>' : ''}
    </div>
    <div class="cal-layout">
      <div class="cal-caja">${htmlMes({ anio: CAL.anio, mes: CAL.mes, eventos: evs, hoy, seleccionado: CAL.sel })}</div>
      <div class="cal-dia" id="cal-dia">${htmlDia(CAL.sel, evs)}</div>
    </div>`
}

function htmlDia(fecha, evs) {
  const del = evs.filter(e => e.fecha === fecha).sort(ordenEventos)
  const fila = (e) => {
    if (e.auto) return `
      <li class="cal-it cal-it-auto">
        <i class="cal-punto cal-c${e.color} cal-auto"></i>
        <div><strong>${esc(e.marca)} · Edición ${esc(e.edicion)}</strong><span>${esc(e.curso || '')}</span></div>
      </li>`
    const x = e.crono
    const [, etiqueta, icono] = tipoCrono(x.tipo)
    const meet = enlaceOk(x.enlace_meet), grab = enlaceOk(x.enlace_grabacion)
    return `
      <li class="cal-it">
        <i class="cal-punto cal-c${e.color}"></i>
        <div>
          <strong>${esc(x.titulo)}</strong>
          <span><i class="${icono}"></i> ${esc(etiqueta)}${x.hora ? ' · ' + esc(horasTexto(x)) : ''}</span>
          <span>${e.general ? 'Para todos los alumnos' : esc(e.curso || '') + (e.edicion ? ' · Edición ' + esc(e.edicion) : ' · Todas las ediciones')}</span>
          ${x.descripcion ? `<p>${esc(x.descripcion)}</p>` : ''}
          <div class="cal-it-acc">
            ${meet ? `<a href="${esc(meet)}" target="_blank" rel="noopener"><i class="fa-solid fa-video"></i> Meet</a>` : (x.tipo === 'reunion' ? '<span class="sp sp-pendiente">Sin enlace de Meet</span>' : '')}
            ${grab ? `<a href="${esc(grab)}" target="_blank" rel="noopener"><i class="fa-solid fa-circle-play"></i> Grabación</a>` : ''}
            <button type="button" class="act-btn ab-nota" data-cal="editar" data-id="${esc(x.id)}"><i class="fa-solid fa-pen"></i> Editar</button>
          </div>
        </div>
      </li>`
  }
  return `
    <div class="cal-dia-cab">
      <h4>${esc(diaTexto(fecha))}</h4>
      <button type="button" class="btn btn-sm btn-ghost" data-cal="nueva" data-fecha="${esc(fecha)}"><i class="fa-solid fa-plus"></i> Agregar</button>
    </div>
    ${del.length ? `<ul class="cal-it-lista">${del.map(fila).join('')}</ul>` : '<p class="cal-dia-vacio">No hay actividades este día.</p>'}`
}

function onClick(e) {
  const nav = e.target.closest('[data-cal-nav]')
  if (nav) {
    const v = nav.dataset.calNav
    if (v === 'hoy') { const h = hoyLima(); CAL.anio = +h.slice(0, 4); CAL.mes = +h.slice(5, 7) - 1; CAL.sel = h }
    else {
      const d = new Date(Date.UTC(CAL.anio, CAL.mes + (+v), 1))
      CAL.anio = d.getUTCFullYear(); CAL.mes = d.getUTCMonth()
    }
    return render()
  }
  const ev = e.target.closest('[data-cal-ev]')
  if (ev) {
    const x = CAL.evs?.find(z => z.id === ev.dataset.calEv)
    if (x && !x.auto) return abrirModal(x.crono)
    if (x) { CAL.sel = x.fecha; return render() }
  }
  const b = e.target.closest('[data-cal]')
  if (b) {
    if (b.dataset.cal === 'nueva') return abrirModal(null, b.dataset.fecha || CAL.sel)
    if (b.dataset.cal === 'editar') return abrirModal(CAL.items.find(z => z.id === b.dataset.id))
  }
  const dia = e.target.closest('[data-cal-dia]')
  if (dia) { CAL.sel = dia.dataset.calDia; render() }
}

function onChange(e) {
  if (e.target.id === 'cal-f-curso')  { CAL.filtroCurso = e.target.value; render() }
  if (e.target.id === 'cal-f-ed')     { CAL.filtroEd = e.target.value; render() }
  if (e.target.id === 'cal-f-fechas') { CAL.conFechas = e.target.checked; render() }
}

async function modulosDe(courseId) {
  if (!CAL.modulos.has(courseId)) {
    const { data } = await supabase.from('modules').select('id, titulo, orden').eq('course_id', courseId).order('orden')
    CAL.modulos.set(courseId, data || [])
  }
  return CAL.modulos.get(courseId)
}

function abrirModal(x, fecha = '') {
  const nueva = !x
  const ed = x?.edicion_id ? edPorId(x.edicion_id) : null
  if (x?.edicion_id && !ed) { toast('No se encontró la edición de esta actividad', 'wa'); return }
  $('mc-titulo').textContent = nueva ? 'Nueva actividad' : 'Editar actividad'
  $('mc-desc').textContent = nueva ? 'Elige para quién es: algunas ediciones, todo un curso o todos los alumnos.'
    : ed ? `${cursoDe(ed)?.titulo || ''} · Edición ${ed.nombre}`
    : x.course_id ? `${CAL.cursos.get(x.course_id)?.titulo || ''} · todas las ediciones`
    : 'Aviso general para todos los alumnos'
  const cursosLista = [...CAL.cursos.values()]
  $('mc-borrar').hidden = nueva
  $('mc-form').innerHTML = `
    <div class="f2">
      <div class="fg">
        <label class="fl" for="mc-tipo">Tipo *</label>
        <select class="fi" id="mc-tipo">
          ${TIPOS_CRONO.map(([v, t]) => `<option value="${v}" ${(x?.tipo || 'reunion') === v ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
      </div>
      <div class="fg">
        <label class="fl" for="mc-fecha">Fecha *</label>
        <input class="fi" type="date" id="mc-fecha" value="${esc(x?.fecha || fecha)}"/>
      </div>
    </div>
    ${nueva ? `
    <div class="fg">
      <div class="fl">¿Para quién? *</div>
      <div class="cal-para" role="radiogroup">
        <label><input type="radio" name="mc-para" value="ediciones" checked/> Algunas ediciones</label>
        <label><input type="radio" name="mc-para" value="curso"/> Todo un curso <span>(todas sus ediciones, también las futuras)</span></label>
        <label><input type="radio" name="mc-para" value="general"/> Todos los alumnos <span>(aviso general)</span></label>
      </div>
    </div>
    <div class="fg" data-mc="para-ediciones">
      <div class="cal-eds-cab">
        <div class="fl">Ediciones *</div>
        <button type="button" class="btn btn-sm btn-ghost" id="mc-marcar"><i class="fa-solid fa-check-double"></i> Marcar todas</button>
      </div>
      <div class="cal-eds" id="mc-eds"></div>
      <label class="cal-chk cal-chk-todas"><input type="checkbox" id="mc-todas"/> Mostrar también las ediciones que no están en curso ese día</label>
    </div>
    <div class="fg" data-mc="para-curso" hidden>
      <label class="fl" for="mc-curso">Curso *</label>
      <select class="fi" id="mc-curso">
        <option value="">Elige el curso...</option>
        ${cursosLista.map(c => `<option value="${esc(c.id)}">${esc(c.titulo)}${c.activo ? '' : ' (oculto)'}</option>`).join('')}
      </select>
      <div class="ed-nota">Lo verán todos los alumnos matriculados en este curso, de cualquier edición.</div>
    </div>
    <div class="ed-nota" data-mc="para-general" hidden>Lo verán todos los alumnos con su cuenta activa, en su calendario y, si es una sesión de hoy o mañana, en "Mis cursos".</div>` : ''}
    <div class="fg" data-mc="modulo" hidden>
      <label class="fl" for="mc-modulo">Módulo</label>
      <select class="fi" id="mc-modulo"><option value="">(ninguno)</option></select>
      <div class="ed-nota" id="mc-modulo-nota"></div>
    </div>
    <div class="fg">
      <label class="fl" for="mc-tit">Título *</label>
      <input class="fi" id="mc-tit" maxlength="200" value="${esc(x?.titulo || '')}"/>
    </div>
    <div class="f2" data-mc="horas">
      <div class="fg">
        <label class="fl" for="mc-hora">Hora de inicio <span data-mc-req>*</span></label>
        <input class="fi" type="time" id="mc-hora" value="${esc(hhmm(x?.hora))}"/>
      </div>
      <div class="fg">
        <label class="fl" for="mc-hora-fin">Hora de término</label>
        <input class="fi" type="time" id="mc-hora-fin" value="${esc(hhmm(x?.hora_fin))}"/>
      </div>
    </div>
    <div class="fg" data-mc="meet">
      <label class="fl" for="mc-meet">Enlace de Meet</label>
      <input class="fi" id="mc-meet" maxlength="300" placeholder="https://meet.google.com/abc-defg-hij" value="${esc(x?.enlace_meet || '')}"/>
      <div class="ed-nota">El alumno ve el botón "Entrar a la sesión". Puedes ponerlo después.</div>
    </div>
    <div class="fg" data-mc="grab">
      <label class="fl" for="mc-grab">Enlace de la grabación</label>
      <input class="fi" id="mc-grab" maxlength="300" placeholder="https://youtu.be/... (después de la sesión)" value="${esc(x?.enlace_grabacion || '')}"/>
    </div>
    <div class="fg">
      <label class="fl" for="mc-nota">Nota para el alumno</label>
      <textarea id="mc-nota" maxlength="500" placeholder="Opcional: qué se verá, qué debe preparar...">${esc(x?.descripcion || '')}</textarea>
    </div>`

  const titulos = { reunion: 'Ej.: Sesión en vivo 1: presentación del curso', modulo: 'Ej.: Empieza el Módulo 2', limite: 'Ej.: Último día para enviar el trabajo final', otro: 'Ej.: Feriado: no hay sesión' }
  const para = () => nueva ? $('mc-form').querySelector('input[name="mc-para"]:checked').value
                           : (x.edicion_id ? 'ediciones' : x.course_id ? 'curso' : 'general')
  const marcadas = () => nueva ? [...$('mc-eds').querySelectorAll('input:checked')].map(i => i.value) : (x.edicion_id ? [x.edicion_id] : [])

  const cursoModulo = () => {
    const p = para()
    if (p === 'curso') return nueva ? $('mc-curso').value : x.course_id
    if (p === 'ediciones') { const ids = marcadas(); return ids.length === 1 ? edPorId(ids[0])?.course_id : '' }
    return ''
  }

  const ajustarModulo = async () => {
    const caja = $('mc-form').querySelector('[data-mc="modulo"]')
    if ($('mc-tipo').value !== 'modulo') { caja.hidden = true; return }
    caja.hidden = false
    const cid = cursoModulo()
    const sel = $('mc-modulo')
    if (!cid) {
      sel.innerHTML = '<option value="">(ninguno)</option>'; sel.disabled = true
      $('mc-modulo-nota').textContent = para() === 'general' ? 'Un aviso general no va con un módulo.' : 'Para elegir el módulo, marca una sola edición o elige un curso.'
      return
    }
    const mods = await modulosDe(cid)
    const actual = sel.value || x?.module_id || ''
    sel.disabled = false
    sel.innerHTML = '<option value="">(ninguno)</option>' + mods.map(m => `<option value="${esc(m.id)}" ${m.id === actual ? 'selected' : ''}>${esc(m.titulo)}</option>`).join('')
    $('mc-modulo-nota').textContent = ''
  }
  const ajustar = () => {
    const t = $('mc-tipo').value, vivo = t === 'reunion'
    $('mc-form').querySelector('[data-mc="meet"]').hidden = !vivo
    $('mc-form').querySelector('[data-mc="grab"]').hidden = !vivo
    $('mc-form').querySelector('[data-mc-req]').hidden = !vivo
    $('mc-tit').placeholder = titulos[t] || ''
    ajustarModulo()
  }

  const pintarEds = () => {
    if (!nueva) return
    const f = $('mc-fecha').value
    const antes = new Set(marcadas())
    const todas = $('mc-todas').checked
    const activa = (e) => f && e.inscripcion_desde <= f && f <= e.cierre
    const lista = CAL.ediciones
      .filter(e => todas || activa(e) || antes.has(e.id))
      .sort((a, b) => (activa(b) - activa(a)) || (cursoDe(a)?.orden ?? 0) - (cursoDe(b)?.orden ?? 0) || b.inicio.localeCompare(a.inicio))
    $('mc-eds').innerHTML = lista.length ? lista.map(e => `
      <label class="cal-ed">
        <input type="checkbox" value="${esc(e.id)}" ${antes.has(e.id) ? 'checked' : ''}/>
        <i class="cal-punto cal-c${cursoDe(e)?.color ?? 0}"></i>
        <span><strong>${esc(cursoDe(e)?.titulo || '')}</strong>
          <em>Edición ${esc(e.nombre)} · del ${fmtDia(e.inicio)} al ${fmtDia(e.cierre)}${activa(e) ? '' : ' · fuera de fechas ese día'}</em></span>
      </label>`).join('')
      : `<p class="cal-dia-vacio">${f ? 'Ese día no hay ediciones en curso. Marca "Mostrar también..." para ver todas.' : 'Primero elige la fecha.'}</p>`
  }
  $('mc-tipo').addEventListener('change', ajustar)
  $('mc-modulo').addEventListener('change', () => {
    const m = [...$('mc-modulo').options].find(o => o.selected && o.value)
    if (m && !$('mc-tit').value.trim()) $('mc-tit').value = 'Empieza: ' + m.textContent
  })
  if (nueva) {
    $('mc-fecha').addEventListener('change', pintarEds)
    $('mc-todas').addEventListener('change', pintarEds)
    $('mc-eds').addEventListener('change', ajustarModulo)
    $('mc-curso').addEventListener('change', ajustarModulo)
    $('mc-marcar').addEventListener('click', () => {
      const cajas = [...$('mc-eds').querySelectorAll('input')]
      const todas = cajas.length && cajas.every(c => c.checked)
      cajas.forEach(c => { c.checked = !todas })
      $('mc-marcar').innerHTML = todas ? '<i class="fa-solid fa-check-double"></i> Marcar todas' : '<i class="fa-solid fa-xmark"></i> Quitar todas'
      CAL.sucio = true
      ajustarModulo()
    })
    $('mc-form').querySelectorAll('input[name="mc-para"]').forEach(r => r.addEventListener('change', () => {
      const p = para()
      $('mc-form').querySelector('[data-mc="para-ediciones"]').hidden = p !== 'ediciones'
      $('mc-form').querySelector('[data-mc="para-curso"]').hidden = p !== 'curso'
      $('mc-form').querySelector('[data-mc="para-general"]').hidden = p !== 'general'
      ajustarModulo()
    }))
    pintarEds()

    const cajas = $('mc-eds').querySelectorAll('input')
    if (cajas.length === 1) cajas[0].checked = true
  }
  ajustar()

  CAL.guardar = () => guardar(x, para(), marcadas(), nueva ? $('mc-curso').value : x.course_id)
  CAL.borrar = x ? () => borrar(x) : null
  CAL.sucio = false
  $('modal-cal').classList.add('open')
  ;(nueva ? $('mc-fecha') : $('mc-tit')).focus()
}

async function guardar(x, para, ids, cursoId) {
  const tipo = $('mc-tipo').value, vivo = tipo === 'reunion'
  const conModulo = tipo === 'modulo' && ((para === 'ediciones' && ids.length === 1) || para === 'curso')
  const datos = {
    tipo,
    titulo:      $('mc-tit').value.trim(),
    fecha:       $('mc-fecha').value,
    hora:        $('mc-hora').value || null,
    hora_fin:    $('mc-hora-fin').value || null,
    module_id:   conModulo ? ($('mc-modulo').value || null) : null,
    enlace_meet: vivo ? ($('mc-meet').value.trim() || null) : null,
    enlace_grabacion: vivo ? ($('mc-grab').value.trim() || null) : null,
    descripcion: $('mc-nota').value.trim() || null,
  }
  if (!datos.fecha)  { toast('Pon la fecha', 'wa'); return false }
  if (para === 'ediciones' && !ids.length) { toast('Marca al menos una edición', 'wa'); return false }
  if (para === 'curso' && !cursoId)        { toast('Elige el curso', 'wa'); return false }
  if (!datos.titulo) { toast('Escribe el título', 'wa'); return false }
  if (vivo && !datos.hora) { toast('Pon la hora de inicio de la sesión', 'wa'); return false }
  if (datos.hora_fin && (!datos.hora || datos.hora_fin <= datos.hora)) { toast('La hora de término debe ser después del inicio', 'wa'); return false }
  for (const [k, nombre] of [['enlace_meet', 'de Meet'], ['enlace_grabacion', 'de la grabación']]) {
    if (datos[k] && !enlaceOk(datos[k])) { toast(`El enlace ${nombre} debe empezar con https://`, 'wa'); return false }
  }
  const fuera = (para === 'ediciones' ? ids : []).map(edPorId).filter(e => e && (datos.fecha < e.inicio || datos.fecha > e.cierre))
  if (fuera.length && !confirm(`La fecha ${fmtDia(datos.fecha)} está fuera del curso en:\n${fuera.map(e => `· ${cursoDe(e)?.titulo || ''} (${e.nombre}: ${fmtDia(e.inicio)} al ${fmtDia(e.cierre)})`).join('\n')}\n\n¿Guardar igual?`)) return false

  let error
  if (x) ({ error } = await supabase.from('cronograma').update(datos).eq('id', x.id))
  else {
    const filas = para === 'ediciones' ? ids.map(id => ({ ...datos, edicion_id: id }))
                : para === 'curso'     ? [{ ...datos, edicion_id: null, course_id: cursoId }]
                :                        [{ ...datos, edicion_id: null, course_id: null }]
    ;({ error } = await supabase.from('cronograma').insert(filas))
  }
  if (error) { toast('No se pudo guardar: ' + msgError(error), 'wa', 8000); return false }
  toast(x ? 'Actividad actualizada'
        : para === 'general' ? 'Aviso general agregado para todos los alumnos'
        : para === 'curso' ? 'Actividad agregada para todo el curso'
        : ids.length > 1 ? `Actividad agregada en ${ids.length} ediciones` : 'Actividad agregada', 'ok')
  CAL.sel = datos.fecha
  CAL.anio = +datos.fecha.slice(0, 4); CAL.mes = +datos.fecha.slice(5, 7) - 1
  await cargar()
  return true
}

async function borrar(x) {
  if (!confirm(`¿Eliminar "${x.titulo}" (${fmtDia(x.fecha)})?`)) return false
  const { error, count } = await supabase.from('cronograma').delete({ count: 'exact' }).eq('id', x.id)
  if (error)  { toast('No se pudo eliminar: ' + msgError(error), 'wa', 6000); return false }
  if (!count) { toast('No se eliminó (revisa tus permisos).', 'wa', 6000); return false }
  toast('Actividad eliminada', 'ok')
  await cargar()
  return true
}

function cerrarModal(forzar = false) {
  if (!$('modal-cal').classList.contains('open')) return
  if (!forzar && CAL.sucio && !confirm('Tienes cambios sin guardar. ¿Salir sin guardar?')) return
  $('modal-cal').classList.remove('open')
  CAL.guardar = null; CAL.borrar = null
  $('mc-form').innerHTML = ''
}

initCalendario()
