import { supabase, getUsuario, getPerfil, COLUMNAS_CLASE, completarContenido } from './supabase.js?v=202612101830'
import { esc, toast, cargando, urlSegura, parseVideoUrl, tipoRecurso, PORTADAS, rutaPortada, portadaUrl } from './utils.js?v=202612101830'
import { TIPOS_CRONO, tipoCrono, hhmm } from './calendario.js?v=202612101830'

const PERFILES = [
  ['autoridades', 'Autoridades municipales'],
  ['tecnicos',    'Equipo técnico municipal'],
  ['civil',       'Sociedad civil'],
]
const PERFIL_CORTO = { autoridades: 'Autoridades', tecnicos: 'Eq. técnico', civil: 'Soc. civil' }

const ED = {
  cursos: [],
  cursoActual: null,
  modulos: [],
  moduloActual: null,
  clases: [],
  ediciones: [],
  guardar: null,
  importPend: null,
  videoToken: 0,
}

const $ = (id) => document.getElementById(id)

function msgError(error) {
  if (!error) return ''
  if (error.code === '23503') {
    return 'No se puede borrar porque tiene datos de alumnos (avance, notas o matrículas). Puedes ocultarlo en su lugar.'
  }
  if (error.code === '42501' || /row-level security|permission denied/i.test(error.message)) {
    return 'No tienes permiso para hacer este cambio.'
  }
  return error.message
}

async function initEditor() {
  const usuario = await getUsuario()
  if (!usuario) return
  const perfil = await getPerfil(usuario.id)
  if (!perfil?.es_admin && !perfil?.es_profesor) return

  $('editor-cursos').addEventListener('click', onClickEditor)
  $('me-cancelar').addEventListener('click', () => cerrarModal())
  $('me-guardar').addEventListener('click', async (e) => {
    if (!ED.guardar) return
    const restaurar = cargando(e.currentTarget, 'Guardando...')
    const ok = await ED.guardar()
    restaurar()
    if (ok) cerrarModal(true)
  })

  $('me-form').addEventListener('input',  () => { ED.sucio = true })
  $('me-form').addEventListener('change', () => { ED.sucio = true })

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('modal-editor').classList.contains('open')) cerrarModal()
  })

  await cargarCursos()
}

function onClickEditor(e) {
  const b = e.target.closest('[data-ed]')
  if (!b) return
  const { ed, id } = b.dataset
  const acciones = {
    'nuevo-curso':   () => abrirModalCurso(null),
    'editar-curso':  () => abrirModalCurso(ED.cursos.find(c => c.id === id)),
    'abrir-curso':   () => abrirCurso(id),
    'subir-curso':   () => mover(ED.cursos, id, -1, 'courses', cargarCursos),
    'bajar-curso':   () => mover(ED.cursos, id, +1, 'courses', cargarCursos),
    'borrar-curso':  () => borrarCurso(id),
    'nueva-version': () => abrirModalVersion(ED.cursos.find(c => c.id === id)),
    'volver':        () => cargarCursos(),
    'nuevo-modulo':  () => abrirModalModulo(null),
    'editar-modulo': () => abrirModalModulo(ED.modulos.find(m => m.id === id)),
    'subir-modulo':  () => mover(ED.modulos, id, -1, 'modules', recargarModulos),
    'bajar-modulo':  () => mover(ED.modulos, id, +1, 'modules', recargarModulos),
    'ver-modulo':    () => alternarModulo(id),
    'borrar-modulo': () => borrarModulo(id),
    'abrir-modulo':  () => abrirModulo(id),
    'volver-modulos':() => { ED.moduloActual = null; recargarModulos() },
    'nueva-clase':   () => abrirModalClase(null),
    'editar-clase':  () => abrirModalClase(ED.clases.find(c => c.id === id)),
    'subir-clase':   () => mover(ED.clases, id, -1, 'classes', recargarClases),
    'bajar-clase':   () => mover(ED.clases, id, +1, 'classes', recargarClases),
    'ver-clase':     () => alternarClase(id),
    'borrar-clase':  () => borrarClase(id),
    'quiz-clase':    () => abrirModalQuiz(ED.clases.find(c => c.id === id)),
    'ediciones-curso': () => abrirEdiciones(id),
    'nueva-edicion':   () => abrirModalEdicion(null),
    'editar-edicion':  () => abrirModalEdicion(ED.ediciones.find(x => x.id === id)),
    'borrar-edicion':  () => borrarEdicion(id),
    'por-edicion':     () => abrirPorEdicion(),
    'edicion-varios':  () => abrirModalVarios(b.dataset.nombre || ''),
    'editar-grupo':    () => abrirModalGrupo(ED.grupos?.get(normNombre(b.dataset.nombre))),
    'cronograma':      () => abrirCronograma(id, b.dataset.volver || 'ediciones'),
    'crono-volver':    () => (ED.crono?.volver === 'por-edicion' ? abrirPorEdicion() : abrirEdiciones(ED.crono?.edicion.course_id)),
    'crono-nueva':     () => abrirModalCrono(null),
    'crono-editar':    () => abrirModalCrono(ED.crono?.items.find(x => x.id === id)),
    'crono-borrar':    () => borrarCrono(id),
    'ir-seguimiento':  () => document.dispatchEvent(new CustomEvent('admin:ir-seguimiento',
                         { detail: { courseId: id, edicionId: b.dataset.edicion || '', porEmitir: b.dataset.emitir === '1' } })),
  }
  acciones[ed]?.()
}

async function cargarCursos() {
  ED.cursoActual = null
  ED.moduloActual = null
  const { data, error } = await supabase
    .from('courses')

    .select('*, course_profiles(perfil), modules(id, classes(id)), enrollments(count), ediciones(count)')
    .order('orden')
    .order('created_at')
  if (error) {
    $('editor-cursos').innerHTML = `<div class="empty-state">Error cargando cursos: ${esc(error.message)}</div>`
    return
  }
  ED.cursos = data || []
  renderCursos()
}

function renderCursos() {
  const lista = ED.cursos
  const filas = lista.map((c, i) => {
    const perfiles  = (c.course_profiles || []).map(p => `<span class="sp sp-perfil">${esc(PERFIL_CORTO[p.perfil] || p.perfil)}</span>`).join(' ')
    const nMod      = (c.modules || []).length
    const nClases   = (c.modules || []).reduce((s, m) => s + (m.classes || []).length, 0)
    const nAlumnos  = c.enrollments?.[0]?.count || 0
    const nEdic     = c.ediciones?.[0]?.count || 0
    const origen    = c.version_de ? lista.find(x => x.id === c.version_de) : null
    return `
    <li class="ed-item${c.activo && !c.archivado ? '' : ' ed-oculto'}">
      <div class="ed-flechas">
        <button class="ed-flecha" data-ed="subir-curso" data-id="${esc(c.id)}" title="Subir" ${i === 0 ? 'disabled' : ''}><i class="fa-solid fa-chevron-up"></i></button>
        <button class="ed-flecha" data-ed="bajar-curso" data-id="${esc(c.id)}" title="Bajar" ${i === lista.length - 1 ? 'disabled' : ''}><i class="fa-solid fa-chevron-down"></i></button>
      </div>
      <div class="ed-num">${i + 1}</div>
      ${portadaUrl(c) ? `<img class="ed-mini" src="${esc(portadaUrl(c))}" alt="" loading="lazy"/>` : '<span class="ed-mini ed-mini-vacia"><i class="fa-solid fa-image"></i></span>'}
      <div class="ed-main">
        <div class="ed-titulo">${esc(c.titulo)}</div>
        <div class="ed-meta">
          ${c.activo ? '<span class="sp sp-activo">Publicado</span>' : '<span class="sp sp-oculto">Oculto</span>'}
          ${c.archivado ? '<span class="sp sp-oculto" title="Solo lo ven sus matriculados; no recibe inscripciones"><i class="fa-solid fa-box-archive"></i> Archivado</span>' : ''}
          ${perfiles || '<span class="sp sp-rechazado">Sin perfil</span>'}
          <span>· ${nMod} módulo${nMod === 1 ? '' : 's'} · ${nClases} clase${nClases === 1 ? '' : 's'} · ${nAlumnos} matriculado${nAlumnos === 1 ? '' : 's'} · ${nEdic} edici${nEdic === 1 ? 'ón' : 'ones'}</span>
          ${c.requiere_trabajo ? '<span>· <i class="fa-solid fa-file-circle-check"></i> Pide trabajo final</span>' : ''}
          ${c.horas ? `<span>· ${esc(c.horas)} h académicas</span>` : '<span class="sp sp-pendiente" title="Sin las horas no se puede emitir la constancia">Faltan las horas</span>'}
          ${c.version_de ? `<span class="ed-version">· <i class="fa-regular fa-copy"></i> Nueva versión de «${esc(origen?.titulo || 'otro curso')}»</span>` : ''}
        </div>
      </div>
      <div class="ed-acts">
        <button class="act-btn ab-ver" data-ed="abrir-curso" data-id="${esc(c.id)}"><i class="fa-solid fa-layer-group"></i> Módulos</button>
        <button class="act-btn ab-ver" data-ed="ediciones-curso" data-id="${esc(c.id)}"><i class="fa-regular fa-calendar-days"></i> Ediciones</button>
        <button class="act-btn ab-ver" data-ed="nueva-version" data-id="${esc(c.id)}" title="Copia del curso con todo su contenido, para el año siguiente"><i class="fa-regular fa-copy"></i> Nueva versión</button>
        <button class="act-btn ab-nota" data-ed="editar-curso" data-id="${esc(c.id)}"><i class="fa-solid fa-pen"></i> Editar</button>
        <button class="act-btn ab-eliminar" data-ed="borrar-curso" data-id="${esc(c.id)}" title="Eliminar"><i class="fa-solid fa-trash"></i></button>
      </div>
    </li>`
  }).join('')

  $('editor-cursos').innerHTML = `
    <div class="ed-toolbar">
      <div>
        <h3>Cursos</h3>
        <div class="ed-sub">Crea y ordena los cursos. Dentro de cada curso están sus módulos.</div>
      </div>
      <div class="ed-toolbar-acts">
        <button class="btn btn-sm btn-ghost" data-ed="por-edicion" title="Cada edición (por ejemplo 2027-I) con todos sus cursos, fechas y alumnos"><i class="fa-regular fa-calendar-days"></i> Ver por edición</button>
        <button class="btn btn-sm btn-ghost" data-ed="edicion-varios" title="La misma edición (por ejemplo 2027-I) en varios cursos a la vez"><i class="fa-solid fa-calendar-plus"></i> Edición en varios cursos</button>
        <button class="btn btn-sm btn-grad" data-ed="nuevo-curso"><i class="fa-solid fa-plus"></i> Nuevo curso</button>
      </div>
    </div>
    ${lista.length ? `<ul class="ed-list">${filas}</ul>`
                   : '<div class="empty-state"><i class="fa-solid fa-book-open"></i>Todavía no hay cursos</div>'}`
}

function abrirModalCurso(curso) {
  const nuevo = !curso
  const sel = new Set((curso?.course_profiles || []).map(p => p.perfil))
  const actual = curso?.imagen_url || ''
  $('me-titulo').textContent = nuevo ? 'Nuevo curso' : 'Editar curso'
  $('me-desc').textContent = nuevo ? 'El curso se crea oculto hasta que marques "Publicado".' : ''
  $('me-form').innerHTML = `
    <div class="fg">
      <label class="fl" for="fc-titulo">Título del curso *</label>
      <input class="fi" id="fc-titulo" maxlength="200" value="${esc(curso?.titulo || '')}"/>
    </div>
    <div class="fg">
      <label class="fl" for="fc-desc">Descripción (1 o 2 líneas, se ve en el catálogo)</label>
      <textarea id="fc-desc" maxlength="600">${esc(curso?.descripcion || '')}</textarea>
    </div>
    <div class="fg">
      <label class="fl" for="fc-horas">Horas académicas (salen en la constancia)</label>
      <input class="fi" id="fc-horas" type="number" min="1" max="2000" step="1" inputmode="numeric" style="max-width:160px" value="${esc(curso?.horas ?? '')}"/>
      <div class="ed-nota">Sin este dato no se puede emitir la constancia del curso.</div>
    </div>
    <div class="fg">
      <span class="fl">Portada del curso</span>
      <div class="ed-portadas" role="radiogroup" aria-label="Portada del curso">
        <label class="ed-portada" title="Se elige sola según el título del curso">
          <input type="radio" name="fc-portada" value="" ${actual ? '' : 'checked'}/>
          <span class="ed-portada-auto"><i class="fa-regular fa-image"></i></span>
          <span class="ed-portada-nom">Automática</span>
        </label>
        ${actual && !PORTADAS.some(p => rutaPortada(p.archivo) === actual) ? `
        <label class="ed-portada" title="Imagen que ya tenía el curso">
          <input type="radio" name="fc-portada" value="${esc(actual)}" checked/>
          <img src="${esc(actual)}" alt="" loading="lazy"/>
          <span class="ed-portada-nom">Imagen actual</span>
        </label>` : ''}
        ${PORTADAS.map(p => {
          const ruta = rutaPortada(p.archivo)
          return `<label class="ed-portada" title="${esc(p.nombre)}">
            <input type="radio" name="fc-portada" value="${esc(ruta)}" ${actual === ruta ? 'checked' : ''}/>
            <img src="${esc(ruta)}" alt="" loading="lazy"/>
            <span class="ed-portada-nom">${esc(p.nombre)}</span>
          </label>`
        }).join('')}
      </div>
      <div class="ed-nota">"Automática" elige la imagen según el título. Para sumar portadas nuevas, pídelas al administrador.</div>
    </div>
    <div class="fg">
      <span class="fl">¿Para qué perfiles es este curso? *</span>
      <div class="ed-checks">
        ${PERFILES.map(([v, l]) => `
          <label class="ed-check"><input type="checkbox" name="fc-perfil" value="${v}" ${sel.has(v) ? 'checked' : ''}/> ${l}</label>`).join('')}
      </div>
      ${nuevo ? '' : '<div class="ed-nota">Si quitas un perfil, los alumnos de ese perfil dejarán de ver el curso.</div>'}
    </div>
    <div class="fg ed-checks">
      <label class="ed-check"><input type="checkbox" id="fc-activo" ${curso?.activo ? 'checked' : ''}/>
        <span>Publicado<small>Si está apagado, ningún alumno ve el curso (ni los matriculados).</small></span></label>
      ${nuevo ? '' : `<label class="ed-check"><input type="checkbox" id="fc-archivado" ${curso?.archivado ? 'checked' : ''}/>
        <span>Archivado<small>Para cuando ya tiene una nueva versión: deja de aparecer para los alumnos nuevos y no recibe inscripciones ni ediciones nuevas. Los matriculados lo siguen viendo como siempre (repaso y constancia).</small></span></label>`}
      <label class="ed-check"><input type="checkbox" id="fc-trabajo" ${curso?.requiere_trabajo ? 'checked' : ''}/>
        <span>Pide trabajo final<small>El alumno pega el enlace de Drive de su trabajo y debe estar "conforme" para aprobar.</small></span></label>
    </div>`
  ED.guardar = () => guardarCurso(curso)
  abrirModal()
  $('fc-titulo').focus()
}

async function guardarCurso(curso) {
  const titulo   = $('fc-titulo').value.trim()
  const desc     = $('fc-desc').value.trim()
  const perfiles = [...document.querySelectorAll('input[name="fc-perfil"]:checked')].map(i => i.value)
  if (!titulo)          { toast('Escribe el título del curso', 'wa'); return false }
  if (!perfiles.length) { toast('Elige al menos un perfil', 'wa'); return false }
  const horasTxt = $('fc-horas').value.trim()
  const horas = horasTxt ? Number(horasTxt) : null
  if (horas !== null && (!Number.isInteger(horas) || horas < 1 || horas > 2000)) {
    toast('Las horas deben ser un número entero entre 1 y 2000', 'wa'); return false
  }

  const datos = {
    titulo,
    descripcion: desc || null,
    activo: $('fc-activo').checked,
    requiere_trabajo: $('fc-trabajo').checked,
    horas,
    imagen_url: document.querySelector('input[name="fc-portada"]:checked')?.value || null,
  }
  if ($('fc-archivado')) datos.archivado = $('fc-archivado').checked

  let id = curso?.id
  if (id) {
    const { error } = await supabase.from('courses').update(datos).eq('id', id)
    if (error) { toast('No se pudo guardar: ' + msgError(error), 'wa', 6000); return false }
  } else {
    datos.orden = Math.max(0, ...ED.cursos.map(c => c.orden || 0)) + 1
    const { data, error } = await supabase.from('courses').insert(datos).select('id').single()
    if (error) { toast('No se pudo crear: ' + msgError(error), 'wa', 6000); return false }
    id = data.id
  }

  const antes  = new Set((curso?.course_profiles || []).map(p => p.perfil))
  const quitar = [...antes].filter(p => !perfiles.includes(p))
  const poner  = perfiles.filter(p => !antes.has(p)).map(perfil => ({ course_id: id, perfil }))
  if (quitar.length) {
    const { error } = await supabase.from('course_profiles').delete().eq('course_id', id).in('perfil', quitar)
    if (error) { toast('El curso se guardó, pero falló al quitar perfiles: ' + msgError(error), 'wa', 6000); return false }
  }
  if (poner.length) {
    const { error } = await supabase.from('course_profiles').insert(poner)
    if (error) { toast('El curso se guardó, pero falló al asignar perfiles: ' + msgError(error), 'wa', 6000); return false }
  }

  toast(curso ? 'Curso actualizado' : 'Curso creado', 'ok')
  await cargarCursos()
  return true
}

async function borrarCurso(id) {
  const c = ED.cursos.find(x => x.id === id)
  if (!c) return
  const nAlumnos = c.enrollments?.[0]?.count || 0
  if (nAlumnos > 0) {
    toast(`Este curso tiene ${nAlumnos} matriculado(s), no se puede borrar. Puedes ocultarlo desde "Editar" (desmarca "Publicado").`, 'wa', 8000)
    return
  }
  if (!confirm(`¿Eliminar el curso "${c.titulo}" con todos sus módulos, clases y exámenes? No se puede deshacer.`)) return
  const { error, count } = await supabase.from('courses').delete({ count: 'exact' }).eq('id', id)
  if (error)  { toast('No se pudo eliminar: ' + msgError(error), 'wa', 8000); return }
  if (!count) { toast('No se eliminó el curso (revisa tus permisos).', 'wa', 6000); return }
  toast('Curso eliminado', 'ok')
  await cargarCursos()
}

function abrirModalVersion(curso) {
  if (!curso) return
  const nMod    = (curso.modules || []).length
  const nClases = (curso.modules || []).reduce((s, m) => s + (m.classes || []).length, 0)
  $('me-titulo').textContent = 'Nueva versión del curso'
  $('me-desc').textContent = `Se copia «${curso.titulo}» con todo su contenido para que lo actualices.`
  $('me-form').innerHTML = `
    <div class="fg">
      <label class="fl" for="fver-titulo">Título de la nueva versión *</label>
      <input class="fi" id="fver-titulo" maxlength="200" value="${esc(curso.titulo)}"/>
      <div class="ed-nota">Puede ser el mismo título: es el que saldrá en las constancias de la nueva versión.</div>
    </div>
    <div class="ver-caja">
      <div class="ver-col">
        <strong><i class="fa-regular fa-copy"></i> Se copia</strong>
        <ul>
          <li>${nMod} módulo${nMod === 1 ? '' : 's'} y ${nClases} clase${nClases === 1 ? '' : 's'}, con sus videos, descripciones y materiales</li>
          <li>Los exámenes con sus preguntas</li>
          <li>Descripción, portada, horas, perfiles y si pide trabajo final</li>
        </ul>
      </div>
      <div class="ver-col">
        <strong><i class="fa-solid fa-ban"></i> No se copia</strong>
        <ul>
          <li>Alumnos, avance, notas, consultas ni constancias</li>
          <li>Ediciones ni cronograma: créale su edición nueva</li>
        </ul>
      </div>
    </div>
    <div class="ed-nota ver-pasos"><strong>Después:</strong> la nueva versión queda <strong>oculta</strong>. Revisa y cambia su contenido, créale su edición y márcala como "Publicado". Cuando esté lista, en el curso anterior pulsa "Editar" y marca <strong>"Archivado"</strong>: dejará de verse para los alumnos nuevos y sus matriculados lo conservarán. Quien aprobó el curso anterior podrá matricularse en la nueva versión.</div>`
  ED.guardar = () => guardarVersion(curso)
  abrirModal()
  $('fver-titulo').focus()
}

async function guardarVersion(curso) {
  const titulo = $('fver-titulo').value.trim()
  if (!titulo) { toast('Escribe el título de la nueva versión', 'wa'); return false }
  const { error } = await supabase.rpc('crear_version_curso', { p_course_id: curso.id, p_titulo: titulo })
  if (error) { toast('No se pudo crear la nueva versión: ' + msgError(error), 'wa', 7000); return false }
  toast('Nueva versión creada (oculta). Revisa su contenido, créale su edición y publícala.', 'ok', 7000)
  await cargarCursos()
  return true
}

const ROMANOS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']

const hoyLima = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })

const fmtDia = (d) => d ? d.split('-').reverse().join('/') : '—'

function estadoEdicion(e) {
  const hoy = hoyLima()
  if (e.cerrada)                    return ['sp-oculto',    'Cerrada']
  if (hoy < e.inscripcion_desde)    return ['sp-pendiente', 'Programada']
  if (hoy <= e.inscripcion_hasta)   return ['sp-activo',    'Inscripciones abiertas']
  if (hoy <= e.cierre)              return ['sp-perfil',    'En curso']
  return ['sp-oculto', 'Cerrada']
}

function sugerirNombres(ediciones = ED.ediciones) {
  const hoy = hoyLima()
  let anio = +hoy.slice(0, 4) + (+hoy.slice(5, 7) >= 10 ? 1 : 0)
  let siguiente = 1, romano = true
  let ultima = null
  for (const e of ediciones) {
    const m = /^(\d{4})\s*-\s*([IVX]+|\d+)$/i.exec((e.nombre || '').trim())
    if (!m) continue
    const a = +m[1]
    const esNum = /^\d+$/.test(m[2])
    const k = esNum ? +m[2] : ROMANOS.indexOf(m[2].toUpperCase()) + 1
    if (k < 1) continue
    if (!ultima || a > ultima.a || (a === ultima.a && k > ultima.k)) ultima = { a, k, esNum }
  }
  if (ultima) {
    romano = !ultima.esNum
    if (ultima.a >= anio) { anio = ultima.a; siguiente = ultima.k + 1 }
  }
  const r = `${anio}-${ROMANOS[siguiente - 1] || siguiente}`
  const n = `${anio}-${siguiente}`
  return romano ? [r, n] : [n, r]
}

async function abrirEdiciones(id) {
  ED.cursoActual = ED.cursos.find(c => c.id === id) || null
  if (!ED.cursoActual) return
  await recargarEdiciones()
}

async function recargarEdiciones() {
  const curso = ED.cursoActual
  if (!curso) return
  const { data, error } = await supabase
    .from('ediciones')
    .select('*, enrollments(count)')
    .eq('course_id', curso.id)
    .order('inicio')
    .order('nombre')
  if (error) { toast('Error cargando ediciones: ' + msgError(error), 'wa', 6000); return }
  ED.ediciones = data || []
  renderEdiciones()
}

function renderEdiciones() {
  const curso = ED.cursoActual
  const lista = ED.ediciones
  const filas = lista.map(e => {
    const [clase, texto] = estadoEdicion(e)
    const n = e.enrollments?.[0]?.count || 0
    return `
    <li class="ed-item">
      <div class="ed-main">
        <div class="ed-titulo">Edición ${esc(e.nombre)}</div>
        <div class="ed-meta">
          <span class="sp ${clase}">${esc(texto)}</span>
          <span>· Inscripción: ${fmtDia(e.inscripcion_desde)} al ${fmtDia(e.inscripcion_hasta)}</span>
          <span>· Curso: ${fmtDia(e.inicio)} al ${fmtDia(e.cierre)}</span>
          <span>· ${n} alumno${n === 1 ? '' : 's'}</span>
        </div>
      </div>
      <div class="ed-acts">
        <button class="act-btn ab-ver" data-ed="cronograma" data-id="${esc(e.id)}" title="Sesiones en vivo, enlaces de Meet y fechas límite de esta edición"><i class="fa-regular fa-calendar-check"></i> Cronograma</button>
        <button class="act-btn ab-nota" data-ed="editar-edicion" data-id="${esc(e.id)}"><i class="fa-solid fa-pen"></i> Editar</button>
        <button class="act-btn ab-eliminar" data-ed="borrar-edicion" data-id="${esc(e.id)}" title="Eliminar"><i class="fa-solid fa-trash"></i></button>
      </div>
    </li>`
  }).join('')

  $('editor-cursos').innerHTML = `
    <div class="ed-toolbar">
      <div>
        <button class="ed-back" data-ed="volver"><i class="fa-solid fa-arrow-left"></i> Todos los cursos</button>
        <h3>${esc(curso.titulo)}</h3>
        <div class="ed-sub">Ediciones del curso: cada una con sus fechas de inscripción, inicio y cierre. El alumno solo puede matricularse dentro de la inscripción y estudiar entre el inicio y el cierre.</div>
      </div>
      ${curso.archivado
        ? '<span class="sp sp-oculto" title="Un curso archivado no recibe ediciones nuevas (se desarchiva en Editar)"><i class="fa-solid fa-box-archive"></i> Archivado: sin ediciones nuevas</span>'
        : '<button class="btn btn-sm btn-grad" data-ed="nueva-edicion"><i class="fa-solid fa-plus"></i> Nueva edición</button>'}
    </div>
    ${lista.length ? `<ul class="ed-list">${filas}</ul>`
                   : '<div class="empty-state"><i class="fa-regular fa-calendar-days"></i>Este curso todavía no tiene ediciones</div>'}`
}

function abrirModalEdicion(ed) {
  const nueva = !ed
  const [propuesto, otro] = sugerirNombres()
  $('me-titulo').textContent = nueva ? 'Nueva edición' : `Editar edición ${ed.nombre}`
  $('me-desc').textContent = ED.cursoActual?.titulo || ''
  $('me-form').innerHTML = `
    <div class="fg">
      <label class="fl" for="fe-nombre">Nombre de la edición *</label>
      <input class="fi" id="fe-nombre" maxlength="40" placeholder="Ej.: 2027-I o 2027-1" value="${esc(nueva ? propuesto : ed.nombre)}"/>
      ${nueva ? `<div class="ed-nota">Sugerencias:
        <button type="button" class="ed-sug" data-ed="sugerir-nombre" data-nombre="${esc(propuesto)}">${esc(propuesto)}</button>
        <button type="button" class="ed-sug" data-ed="sugerir-nombre" data-nombre="${esc(otro)}">${esc(otro)}</button>
        · puedes escribir otro.</div>` : ''}
    </div>
    <div class="f2">
      <div class="fg">
        <label class="fl" for="fe-ins-desde">Inscripción desde *</label>
        <input class="fi" type="date" id="fe-ins-desde" value="${esc(ed?.inscripcion_desde || '')}"/>
      </div>
      <div class="fg">
        <label class="fl" for="fe-ins-hasta">Inscripción hasta *</label>
        <input class="fi" type="date" id="fe-ins-hasta" value="${esc(ed?.inscripcion_hasta || '')}"/>
      </div>
    </div>
    <div class="f2">
      <div class="fg">
        <label class="fl" for="fe-inicio">Inicio del curso *</label>
        <input class="fi" type="date" id="fe-inicio" value="${esc(ed?.inicio || '')}"/>
      </div>
      <div class="fg">
        <label class="fl" for="fe-cierre">Cierre del curso *</label>
        <input class="fi" type="date" id="fe-cierre" value="${esc(ed?.cierre || '')}"/>
        <div class="ed-nota">Fecha obligatoria: quien no termine hasta ese día pasa a la próxima edición.</div>
      </div>
    </div>`

  $('me-form').querySelectorAll('[data-ed="sugerir-nombre"]').forEach(b =>
    b.addEventListener('click', () => { $('fe-nombre').value = b.dataset.nombre; ED.sucio = true }))
  ED.guardar = () => guardarEdicion(ed)
  abrirModal()
  $('fe-nombre').focus()
}

async function guardarEdicion(ed) {
  const datos = {
    nombre:            $('fe-nombre').value.trim(),
    inscripcion_desde: $('fe-ins-desde').value,
    inscripcion_hasta: $('fe-ins-hasta').value,
    inicio:            $('fe-inicio').value,
    cierre:            $('fe-cierre').value,
  }
  if (!datos.nombre) { toast('Escribe el nombre de la edición (por ejemplo 2027-I)', 'wa'); return false }
  if (!datos.inscripcion_desde || !datos.inscripcion_hasta || !datos.inicio || !datos.cierre) {
    toast('Completa las cuatro fechas', 'wa'); return false
  }

  if (datos.inscripcion_desde > datos.inscripcion_hasta) { toast('La inscripción no puede terminar antes de empezar', 'wa'); return false }
  if (datos.inicio > datos.cierre)                       { toast('El cierre no puede ser antes del inicio del curso', 'wa'); return false }
  if (datos.inscripcion_hasta > datos.cierre)            { toast('La inscripción debe terminar antes del cierre del curso', 'wa'); return false }

  let error
  if (ed) {
    ({ error } = await supabase.from('ediciones').update(datos).eq('id', ed.id))
  } else {
    datos.course_id = ED.cursoActual.id
    ;({ error } = await supabase.from('ediciones').insert(datos))
  }
  if (error) {
    const msg = error.code === '23505' ? `Ya existe una edición "${datos.nombre}" en este curso.`
              : error.code === '23514' ? 'Revisa las fechas: no están en orden.'
              : msgError(error)
    toast('No se pudo guardar: ' + msg, 'wa', 7000); return false
  }
  toast(ed ? 'Edición actualizada' : `Edición ${datos.nombre} creada`, 'ok')
  await recargarEdiciones()
  return true
}

async function borrarEdicion(id) {
  const e = ED.ediciones.find(x => x.id === id)
  if (!e) return
  const n = e.enrollments?.[0]?.count || 0
  if (n) { toast(`No se puede eliminar: la edición ${e.nombre} tiene ${n} alumno(s) matriculado(s).`, 'wa', 7000); return }
  if (!confirm(`¿Eliminar la edición ${e.nombre}? No se puede deshacer.`)) return
  const { error, count } = await supabase.from('ediciones').delete({ count: 'exact' }).eq('id', id)
  if (error)  { toast('No se pudo eliminar: ' + (error.code === '23503' ? 'tiene alumnos matriculados.' : msgError(error)), 'wa', 7000); return }
  if (!count) { toast('No se eliminó la edición (revisa tus permisos).', 'wa', 6000); return }
  toast('Edición eliminada', 'ok')
  await recargarEdiciones()
}

const diaSemana = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('es-PE', { weekday: 'short', timeZone: 'UTC' }).replace(/[.,\s]+$/, '')

async function abrirCronograma(edicionId, volver = 'ediciones') {
  if (!edicionId) return
  $('editor-cursos').innerHTML = '<div class="loading"><i class="fa-solid fa-spinner fa-spin"></i> Cargando cronograma...</div>'
  const { data: ed, error } = await supabase.from('ediciones')
    .select('id, course_id, nombre, inicio, cierre, courses(titulo)').eq('id', edicionId).maybeSingle()
  if (error || !ed) { toast('No se pudo abrir la edición: ' + msgError(error), 'wa', 6000); return cargarCursos() }
  const { data: mods } = await supabase.from('modules').select('id, titulo, orden').eq('course_id', ed.course_id).order('orden')
  ED.cursoActual = ED.cursos.find(c => c.id === ed.course_id) || { id: ed.course_id, titulo: ed.courses?.titulo || '' }
  ED.crono = { edicion: ed, modulos: mods || [], items: [], volver }
  await recargarCronograma()
}

async function recargarCronograma() {
  const c = ED.crono
  const { data, error } = await supabase.from('cronograma')
    .select('*').eq('edicion_id', c.edicion.id)
    .order('fecha').order('hora', { nullsFirst: true }).order('created_at')
  if (error) { toast('Error cargando el cronograma: ' + msgError(error), 'wa', 6000); return }
  c.items = data || []
  renderCronograma()
}

function renderCronograma() {
  const { edicion: ed, items, modulos, volver } = ED.crono
  const hoy = hoyLima()
  const nombreMod = (id) => modulos.find(m => m.id === id)?.titulo || ''
  const filas = items.map(x => {
    const [, etiqueta, icono] = tipoCrono(x.tipo)
    const horas = x.hora ? `${hhmm(x.hora)}${x.hora_fin ? ' a ' + hhmm(x.hora_fin) : ''}` : ''
    const enlace = (u) => (u && urlSegura(u) !== '#' ? urlSegura(u) : '')
    const meet = enlace(x.enlace_meet), grab = enlace(x.enlace_grabacion)
    const fuera = x.fecha < ed.inicio || x.fecha > ed.cierre
    return `
    <li class="ed-item cr-item${x.fecha < hoy ? ' cr-pasada' : ''}">
      <div class="cr-fecha${x.fecha === hoy ? ' cr-hoy' : ''}"><strong>${esc(fmtDia(x.fecha).slice(0, 5))}</strong><span>${esc(x.fecha === hoy ? 'Hoy' : diaSemana(x.fecha))}</span></div>
      <div class="ed-main">
        <div class="ed-titulo">${esc(x.titulo)}</div>
        <div class="ed-meta">
          <span class="sp sp-perfil cr-tipo-${esc(x.tipo)}"><i class="${icono}"></i> ${esc(etiqueta)}</span>
          ${horas ? `<span>· ${esc(horas)}</span>` : ''}
          ${x.module_id && nombreMod(x.module_id) ? `<span>· ${esc(nombreMod(x.module_id))}</span>` : ''}
          ${meet ? `<span>· <a href="${esc(meet)}" target="_blank" rel="noopener">Meet <i class="fa-solid fa-arrow-up-right-from-square"></i></a></span>` : (x.tipo === 'reunion' ? '<span class="sp sp-pendiente">Sin enlace de Meet</span>' : '')}
          ${grab ? `<span>· <a href="${esc(grab)}" target="_blank" rel="noopener">Grabación <i class="fa-solid fa-arrow-up-right-from-square"></i></a></span>` : ''}
          ${fuera ? '<span class="sp sp-pendiente" title="La fecha está fuera del inicio y el cierre de la edición">Fuera de fechas</span>' : ''}
        </div>
        ${x.descripcion ? `<div class="cr-desc">${esc(x.descripcion)}</div>` : ''}
      </div>
      <div class="ed-acts">
        <button class="act-btn ab-nota" data-ed="crono-editar" data-id="${esc(x.id)}"><i class="fa-solid fa-pen"></i> Editar</button>
        <button class="act-btn ab-eliminar" data-ed="crono-borrar" data-id="${esc(x.id)}" title="Eliminar"><i class="fa-solid fa-trash"></i></button>
      </div>
    </li>`
  }).join('')

  $('editor-cursos').innerHTML = `
    <div class="ed-toolbar">
      <div>
        <button class="ed-back" data-ed="crono-volver"><i class="fa-solid fa-arrow-left"></i> ${volver === 'por-edicion' ? 'Ediciones' : 'Ediciones del curso'}</button>
        <h3>Cronograma · Edición ${esc(ed.nombre)}</h3>
        <div class="ed-sub">${esc(ED.cursoActual?.titulo || '')} · del ${fmtDia(ed.inicio)} al ${fmtDia(ed.cierre)}. Solo lo ven los alumnos de esta edición, en la página del curso. Las horas son de Lima.</div>
      </div>
      <button class="btn btn-sm btn-grad" data-ed="crono-nueva"><i class="fa-solid fa-plus"></i> Nueva actividad</button>
    </div>
    ${items.length ? `<ul class="ed-list">${filas}</ul>`
      : '<div class="empty-state"><i class="fa-regular fa-calendar-check"></i>Esta edición todavía no tiene cronograma. Agrega las sesiones en vivo con su enlace de Meet, el inicio de cada módulo o las fechas límite.</div>'}`
}

function abrirModalCrono(x) {
  const { edicion: ed, modulos } = ED.crono
  const nueva = !x
  $('me-titulo').textContent = nueva ? 'Nueva actividad del cronograma' : 'Editar actividad'
  $('me-desc').textContent = `Edición ${ed.nombre} · ${ED.cursoActual?.titulo || ''}`
  $('me-form').innerHTML = `
    <div class="f2">
      <div class="fg">
        <label class="fl" for="fr-tipo">Tipo *</label>
        <select class="fi" id="fr-tipo">
          ${TIPOS_CRONO.map(([v, t]) => `<option value="${v}" ${(x?.tipo || 'reunion') === v ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
      </div>
      <div class="fg">
        <label class="fl" for="fr-fecha">Fecha *</label>
        <input class="fi" type="date" id="fr-fecha" value="${esc(x?.fecha || '')}"/>
      </div>
    </div>
    <div class="fg" data-cr="modulo">
      <label class="fl" for="fr-modulo">Módulo</label>
      <select class="fi" id="fr-modulo">
        <option value="">(ninguno)</option>
        ${modulos.map(m => `<option value="${esc(m.id)}" ${x?.module_id === m.id ? 'selected' : ''}>${esc(m.titulo)}</option>`).join('')}
      </select>
    </div>
    <div class="fg">
      <label class="fl" for="fr-titulo">Título *</label>
      <input class="fi" id="fr-titulo" maxlength="200" value="${esc(x?.titulo || '')}"/>
    </div>
    <div class="f2" data-cr="horas">
      <div class="fg">
        <label class="fl" for="fr-hora">Hora de inicio <span data-cr-req>*</span></label>
        <input class="fi" type="time" id="fr-hora" value="${esc(hhmm(x?.hora))}"/>
      </div>
      <div class="fg">
        <label class="fl" for="fr-hora-fin">Hora de término</label>
        <input class="fi" type="time" id="fr-hora-fin" value="${esc(hhmm(x?.hora_fin))}"/>
      </div>
    </div>
    <div class="fg" data-cr="meet">
      <label class="fl" for="fr-meet">Enlace de Meet</label>
      <input class="fi" id="fr-meet" maxlength="300" placeholder="https://meet.google.com/abc-defg-hij" value="${esc(x?.enlace_meet || '')}"/>
      <div class="ed-nota">El alumno ve el botón "Entrar a la sesión". Puedes ponerlo después.</div>
    </div>
    <div class="fg" data-cr="grab">
      <label class="fl" for="fr-grab">Enlace de la grabación</label>
      <input class="fi" id="fr-grab" maxlength="300" placeholder="https://youtu.be/... (después de la sesión)" value="${esc(x?.enlace_grabacion || '')}"/>
    </div>
    <div class="fg">
      <label class="fl" for="fr-desc">Nota para el alumno</label>
      <textarea id="fr-desc" maxlength="500" placeholder="Opcional: qué se verá, qué debe preparar...">${esc(x?.descripcion || '')}</textarea>
    </div>`

  const titulos = { reunion: 'Ej.: Sesión en vivo 1: presentación del curso', modulo: 'Ej.: Empieza el Módulo 2', limite: 'Ej.: Último día para enviar el trabajo final', otro: 'Ej.: Feriado: no hay sesión' }
  const ajustar = () => {
    const t = $('fr-tipo').value
    const vivo = t === 'reunion'
    $('me-form').querySelector('[data-cr="modulo"]').hidden = t !== 'modulo'
    $('me-form').querySelector('[data-cr="meet"]').hidden = !vivo
    $('me-form').querySelector('[data-cr="grab"]').hidden = !vivo
    $('me-form').querySelector('[data-cr-req]').hidden = !vivo
    $('fr-titulo').placeholder = titulos[t] || ''
  }
  $('fr-tipo').addEventListener('change', ajustar)

  $('fr-modulo').addEventListener('change', () => {
    const m = modulos.find(z => z.id === $('fr-modulo').value)
    if (m && !$('fr-titulo').value.trim()) $('fr-titulo').value = 'Empieza: ' + m.titulo
  })
  ajustar()
  ED.guardar = () => guardarCrono(x)
  abrirModal()
  $(nueva ? 'fr-fecha' : 'fr-titulo').focus()
}

async function guardarCrono(x) {
  const ed = ED.crono.edicion
  const tipo = $('fr-tipo').value
  const vivo = tipo === 'reunion'
  const datos = {
    tipo,
    titulo:      $('fr-titulo').value.trim(),
    fecha:       $('fr-fecha').value,
    hora:        $('fr-hora').value || null,
    hora_fin:    $('fr-hora-fin').value || null,
    module_id:   tipo === 'modulo' ? ($('fr-modulo').value || null) : null,
    enlace_meet: vivo ? ($('fr-meet').value.trim() || null) : null,
    enlace_grabacion: vivo ? ($('fr-grab').value.trim() || null) : null,
    descripcion: $('fr-desc').value.trim() || null,
  }
  if (!datos.fecha)  { toast('Pon la fecha', 'wa'); return false }
  if (!datos.titulo) { toast('Escribe el título', 'wa'); return false }
  if (vivo && !datos.hora) { toast('Pon la hora de inicio de la sesión', 'wa'); return false }
  if (datos.hora_fin && (!datos.hora || datos.hora_fin <= datos.hora)) { toast('La hora de término debe ser después del inicio', 'wa'); return false }
  for (const [k, nombre] of [['enlace_meet', 'de Meet'], ['enlace_grabacion', 'de la grabación']]) {
    if (datos[k] && (!/^https:\/\//i.test(datos[k]) || urlSegura(datos[k]) === '#' || /\s/.test(datos[k]))) {
      toast(`El enlace ${nombre} debe empezar con https://`, 'wa'); return false
    }
  }
  if ((datos.fecha < ed.inicio || datos.fecha > ed.cierre)
      && !confirm(`La fecha ${fmtDia(datos.fecha)} está fuera de la edición (del ${fmtDia(ed.inicio)} al ${fmtDia(ed.cierre)}). ¿Guardar igual?`)) return false

  let error
  if (x) ({ error } = await supabase.from('cronograma').update(datos).eq('id', x.id))
  else   ({ error } = await supabase.from('cronograma').insert({ ...datos, edicion_id: ed.id }))
  if (error) {
    const falta = /hora_fin|enlace_grabacion|descripcion/i.test(error.message || '')
    toast('No se pudo guardar: ' + (falta ? 'la base de datos no está actualizada.' : msgError(error)), 'wa', 8000)
    return false
  }
  toast(x ? 'Actividad actualizada' : 'Actividad agregada al cronograma', 'ok')
  await recargarCronograma()
  return true
}

async function borrarCrono(id) {
  const x = ED.crono?.items.find(z => z.id === id)
  if (!x) return
  if (!confirm(`¿Eliminar "${x.titulo}" (${fmtDia(x.fecha)}) del cronograma?`)) return
  const { error, count } = await supabase.from('cronograma').delete({ count: 'exact' }).eq('id', id)
  if (error)  { toast('No se pudo eliminar: ' + msgError(error), 'wa', 6000); return }
  if (!count) { toast('No se eliminó (revisa tus permisos).', 'wa', 6000); return }
  toast('Actividad eliminada', 'ok')
  await recargarCronograma()
}

const normNombre = (t) => (t || '').trim().toUpperCase()

async function abrirModalVarios(nombreFijo) {
  const [{ data: eds, error: e1 }, { data: cursos, error: e2 }] = await Promise.all([
    supabase.from('ediciones').select('course_id, nombre, inscripcion_desde, inscripcion_hasta, inicio, cierre'),
    supabase.from('courses').select('id, titulo, orden, activo, archivado').order('orden').order('created_at'),
  ])
  if (e1 || e2) { toast('No se pudieron cargar los cursos: ' + msgError(e1 || e2), 'wa', 6000); return }
  const todas = eds || []
  const lista = (cursos || []).filter(c => !c.archivado)
  if (!lista.length) { toast('Todavía no hay cursos', 'wa'); return }

  const base = nombreFijo ? todas.find(x => normNombre(x.nombre) === normNombre(nombreFijo)) : null
  const [propuesto, otro] = sugerirNombres(todas)

  $('me-titulo').textContent = nombreFijo ? `Agregar cursos a la edición ${nombreFijo}` : 'Nueva edición en varios cursos'
  $('me-desc').textContent = nombreFijo
    ? 'Marca los cursos que también tendrán esta edición y pon el inicio y el cierre de cada uno.'
    : 'El nombre y la inscripción son los mismos para todos; el inicio y el cierre, de cada curso.'
  $('me-form').innerHTML = `
    <div class="fg">
      <label class="fl" for="fv-nombre">Nombre de la edición *</label>
      <input class="fi" id="fv-nombre" maxlength="40" placeholder="Ej.: 2027-I o 2027-1"
             value="${esc(nombreFijo || propuesto)}" ${nombreFijo ? 'readonly' : ''}/>
      ${nombreFijo ? '' : `<div class="ed-nota">Sugerencias:
        <button type="button" class="ed-sug" data-nombre="${esc(propuesto)}">${esc(propuesto)}</button>
        <button type="button" class="ed-sug" data-nombre="${esc(otro)}">${esc(otro)}</button>
        · puedes escribir otro.</div>`}
    </div>
    <div class="f2">
      <div class="fg">
        <label class="fl" for="fv-ins-desde">Inscripción desde *</label>
        <input class="fi" type="date" id="fv-ins-desde" value="${esc(base?.inscripcion_desde || '')}"/>
      </div>
      <div class="fg">
        <label class="fl" for="fv-ins-hasta">Inscripción hasta *</label>
        <input class="fi" type="date" id="fv-ins-hasta" value="${esc(base?.inscripcion_hasta || '')}"/>
      </div>
    </div>
    ${base ? '<div class="ed-nota ev-nota-ins">Es la inscripción de esta edición en los otros cursos; puedes cambiarla para los que agregas.</div>' : ''}
    <div class="fg">
      <div class="fl">Cursos *</div>
      <div class="ev-lista" id="fv-cursos">
        <div class="ev-fila ev-cab"><span></span><span>Curso</span><span>Inicio del curso</span><span>Cierre del curso</span><span></span></div>
        ${lista.map(c => `
        <div class="ev-fila" data-curso="${esc(c.id)}">
          <input type="checkbox" class="ev-check" id="fv-c-${esc(c.id)}" ${c.activo ? 'checked' : ''} aria-label="Incluir ${esc(c.titulo)}"/>
          <label class="ev-curso" for="fv-c-${esc(c.id)}">${esc(c.titulo)}
            ${c.activo ? '' : '<span class="sp sp-oculto">Oculto</span>'}
            <span class="ev-ya" hidden></span></label>
          <input class="fi ev-inicio" type="date" aria-label="Inicio de ${esc(c.titulo)}"/>
          <input class="fi ev-cierre" type="date" aria-label="Cierre de ${esc(c.titulo)}"/>
          <button type="button" class="ev-copiar" title="Usar estas fechas en los demás cursos marcados" aria-label="Copiar estas fechas a los demás cursos marcados"><i class="fa-regular fa-clone"></i></button>
        </div>`).join('')}
      </div>
      <div class="ed-nota">Con <i class="fa-regular fa-clone"></i> copias el inicio y el cierre de un curso a los demás marcados. Quien no termine hasta el cierre de su curso pasa a la próxima edición.</div>
    </div>`

  const filas = [...$('me-form').querySelectorAll('.ev-fila[data-curso]')]

  const revisarNombre = () => {
    const n = normNombre($('fv-nombre').value)
    let libres = 0
    for (const f of filas) {
      const ya = n && todas.find(x => x.course_id === f.dataset.curso && normNombre(x.nombre) === n)
      const chk = f.querySelector('.ev-check'), aviso = f.querySelector('.ev-ya')
      f.classList.toggle('ev-tiene', !!ya)
      chk.disabled = !!ya
      if (ya) {
        chk.checked = false
        aviso.hidden = false
        aviso.textContent = `Ya tiene la edición ${ya.nombre}: ${fmtDia(ya.inicio)} al ${fmtDia(ya.cierre)}`
      } else {
        aviso.hidden = true
        libres++
      }
      f.querySelectorAll('input[type=date], .ev-copiar').forEach(el => { el.disabled = !!ya })
    }
    return libres
  }
  $('fv-nombre').addEventListener('input', revisarNombre)
  $('me-form').querySelectorAll('.ed-sug').forEach(b =>
    b.addEventListener('click', () => { $('fv-nombre').value = b.dataset.nombre; ED.sucio = true; revisarNombre() }))
  $('fv-cursos').addEventListener('click', (e) => {
    const b = e.target.closest('.ev-copiar')
    if (!b) return
    const f = b.closest('.ev-fila')
    const ini = f.querySelector('.ev-inicio').value, cie = f.querySelector('.ev-cierre').value
    if (!ini && !cie) { toast('Primero pon el inicio y el cierre de este curso', 'wa'); return }
    let n = 0
    for (const o of filas) {
      if (o === f || !o.querySelector('.ev-check').checked) continue
      if (ini) o.querySelector('.ev-inicio').value = ini
      if (cie) o.querySelector('.ev-cierre').value = cie
      n++
    }
    ED.sucio = true
    toast(n ? `Fechas copiadas a ${n} curso${n === 1 ? '' : 's'}` : 'No hay otros cursos marcados', n ? 'ok' : 'wa')
  })
  const libres = revisarNombre()

  $('modal-editor').querySelector('.modal').classList.add('modal-varios')
  ED.guardar = () => guardarVarios(filas, todas)
  abrirModal()
  if (nombreFijo && !libres) toast(`Todos los cursos ya tienen la edición ${nombreFijo}`, 'wa', 6000)
  ;(nombreFijo ? $('fv-ins-desde') : $('fv-nombre')).focus()
}

async function guardarVarios(filas, todas) {
  const nombre = $('fv-nombre').value.trim()
  const desde = $('fv-ins-desde').value, hasta = $('fv-ins-hasta').value
  if (!nombre) { toast('Escribe el nombre de la edición (por ejemplo 2027-I)', 'wa'); return false }
  if (!desde || !hasta) { toast('Completa las fechas de inscripción', 'wa'); return false }
  if (desde > hasta) { toast('La inscripción no puede terminar antes de empezar', 'wa'); return false }

  const marcadas = filas.filter(f => f.querySelector('.ev-check').checked && !f.querySelector('.ev-check').disabled)
  if (!marcadas.length) { toast('Marca al menos un curso', 'wa'); return false }

  const datos = []
  for (const f of marcadas) {
    const titulo = f.querySelector('.ev-curso').firstChild.textContent.trim()
    const inicio = f.querySelector('.ev-inicio').value, cierre = f.querySelector('.ev-cierre').value
    const mal = (m) => { toast(`${titulo}: ${m}`, 'wa', 7000); f.querySelector(inicio ? '.ev-cierre' : '.ev-inicio').focus(); return false }
    if (!inicio || !cierre)  return mal('falta el inicio o el cierre del curso')
    if (inicio > cierre)     return mal('el cierre no puede ser antes del inicio')
    if (hasta > cierre)      return mal('la inscripción debe terminar antes del cierre del curso')

    if (todas.some(x => x.course_id === f.dataset.curso && normNombre(x.nombre) === normNombre(nombre))) {
      return mal(`ya tiene la edición ${nombre}`)
    }
    datos.push({ course_id: f.dataset.curso, nombre, inscripcion_desde: desde, inscripcion_hasta: hasta, inicio, cierre })
  }

  const { error } = await supabase.from('ediciones').insert(datos)
  if (error) {
    const msg = error.code === '23505' ? `algún curso ya tiene la edición "${nombre}". Vuelve a abrir la ventana para ver cuál.`
              : error.code === '23514' ? 'revisa las fechas: no están en orden.'
              : msgError(error)
    toast('No se creó ninguna: ' + msg, 'wa', 8000); return false
  }
  toast(`Edición ${nombre} creada en ${datos.length} curso${datos.length === 1 ? '' : 's'}`, 'ok')
  await abrirPorEdicion()
  return true
}

async function abrirModalGrupo(g) {
  if (!g) return
  const { data: eds, error } = await supabase.from('ediciones').select('id, course_id, nombre')
  if (error) { toast('No se pudieron cargar las ediciones: ' + msgError(error), 'wa', 6000); return }
  const filasG = [...g.filas].sort((a, b) => (a.curso_orden ?? 0) - (b.curso_orden ?? 0) || a.curso_titulo.localeCompare(b.curso_titulo))
  const mismo = (k) => filasG.every(r => r[k] === filasG[0][k])
  const insIgual = mismo('inscripcion_desde') && mismo('inscripcion_hasta')
  const constancias = filasG.reduce((s, r) => s + (r.constancias || 0), 0)
  const alumnos = filasG.reduce((s, r) => s + (r.matriculados || 0), 0)

  $('me-titulo').textContent = `Editar la edición ${g.nombre}`
  $('me-desc').textContent = `${filasG.length} curso${filasG.length === 1 ? '' : 's'} · ${alumnos} alumno${alumnos === 1 ? '' : 's'}. Para sumar cursos usa "Agregar cursos".`
  $('me-form').innerHTML = `
    <div class="fg">
      <label class="fl" for="fg-nombre">Nombre de la edición *</label>
      <input class="fi" id="fg-nombre" maxlength="40" value="${esc(g.nombre)}"/>
      <div class="ed-nota">Se cambia en todos sus cursos.${alumnos ? ' Los alumnos verán el nombre nuevo.' : ''}${constancias ? ` Las ${constancias} constancia${constancias === 1 ? '' : 's'} ya emitida${constancias === 1 ? '' : 's'} conservan el nombre anterior hasta que uses "Actualizar datos".` : ''}</div>
    </div>
    <div class="f2">
      <div class="fg">
        <label class="fl" for="fg-ins-desde">Inscripción desde${insIgual ? ' *' : ''}</label>
        <input class="fi" type="date" id="fg-ins-desde" value="${esc(insIgual ? filasG[0].inscripcion_desde : '')}"/>
      </div>
      <div class="fg">
        <label class="fl" for="fg-ins-hasta">Inscripción hasta${insIgual ? ' *' : ''}</label>
        <input class="fi" type="date" id="fg-ins-hasta" value="${esc(insIgual ? filasG[0].inscripcion_hasta : '')}"/>
      </div>
    </div>
    ${insIgual ? '' : '<div class="ed-nota ev-nota-ins">Los cursos tienen inscripciones distintas. Déjalas vacías para no cambiarlas, o pon las dos fechas para usar la misma en todos.</div>'}
    <div class="fg">
      <div class="fl">Cursos de la edición</div>
      <div class="ev-lista" id="fg-cursos">
        <div class="ev-fila ev-fila-g ev-cab"><span>Curso</span><span>Inicio del curso</span><span>Cierre del curso</span><span></span></div>
        ${filasG.map(r => `
        <div class="ev-fila ev-fila-g" data-id="${esc(r.edicion_id)}">
          <div class="ev-curso">${esc(r.curso_titulo)}
            <span class="ev-ya">${r.matriculados ? `${r.matriculados} alumno${r.matriculados === 1 ? '' : 's'}` : 'Sin alumnos'}${insIgual ? '' : ` · inscripción ${fmtDia(r.inscripcion_desde)} al ${fmtDia(r.inscripcion_hasta)}`}</span>
            <span class="ev-quitado" hidden>Se quitará de la edición al guardar</span></div>
          <input class="fi ev-inicio" type="date" value="${esc(r.inicio || '')}" aria-label="Inicio de ${esc(r.curso_titulo)}"/>
          <input class="fi ev-cierre" type="date" value="${esc(r.cierre || '')}" aria-label="Cierre de ${esc(r.curso_titulo)}"/>
          <button type="button" class="ev-quitar" ${r.matriculados ? `disabled title="Tiene ${r.matriculados} alumno(s) en esta edición: no se puede quitar"` : 'title="Quitar este curso de la edición"'}
                  aria-label="Quitar ${esc(r.curso_titulo)} de la edición"><i class="fa-solid fa-trash"></i></button>
        </div>`).join('')}
      </div>
      <div class="ed-nota">Solo se puede quitar un curso que no tenga alumnos en esta edición. Si quitas todos, la edición deja de existir.</div>
    </div>`

  $('fg-cursos').addEventListener('click', (e) => {
    const b = e.target.closest('.ev-quitar')
    if (!b || b.disabled) return
    const f = b.closest('.ev-fila')
    const quitar = !f.classList.contains('ev-quitada')
    f.classList.toggle('ev-quitada', quitar)
    f.querySelector('.ev-quitado').hidden = !quitar
    f.querySelectorAll('input[type=date]').forEach(el => { el.disabled = quitar })
    b.innerHTML = quitar ? '<i class="fa-solid fa-rotate-left"></i>' : '<i class="fa-solid fa-trash"></i>'
    b.title = quitar ? 'Deshacer: dejar este curso en la edición' : 'Quitar este curso de la edición'
    ED.sucio = true
  })

  $('modal-editor').querySelector('.modal').classList.add('modal-varios')
  ED.guardar = () => guardarGrupo(g, filasG, eds || [], insIgual)
  abrirModal()
  $('fg-nombre').focus()
}

async function guardarGrupo(g, filasG, todas, insIgual) {
  const nombre = $('fg-nombre').value.trim()
  const desde = $('fg-ins-desde').value, hasta = $('fg-ins-hasta').value
  if (!nombre) { toast('Escribe el nombre de la edición', 'wa'); return false }
  if (insIgual && (!desde || !hasta)) { toast('Completa las fechas de inscripción', 'wa'); return false }
  if (!insIgual && (!desde !== !hasta)) { toast('Pon las dos fechas de inscripción, o deja las dos vacías', 'wa'); return false }
  if (desde && hasta && desde > hasta) { toast('La inscripción no puede terminar antes de empezar', 'wa'); return false }

  const porId = new Map(filasG.map(r => [r.edicion_id, r]))
  const ids = new Set(filasG.map(r => r.edicion_id))
  const cambios = [], quitar = []
  for (const f of $('fg-cursos').querySelectorAll('.ev-fila[data-id]')) {
    const r = porId.get(f.dataset.id)
    if (f.classList.contains('ev-quitada')) { quitar.push(r); continue }
    const inicio = f.querySelector('.ev-inicio').value, cierre = f.querySelector('.ev-cierre').value
    const insD = desde || r.inscripcion_desde, insH = hasta || r.inscripcion_hasta
    const mal = (m) => { toast(`${r.curso_titulo}: ${m}`, 'wa', 7000); return false }
    if (!inicio || !cierre) return mal('falta el inicio o el cierre del curso')
    if (inicio > cierre)    return mal('el cierre no puede ser antes del inicio')
    if (insH > cierre)      return mal('la inscripción debe terminar antes del cierre del curso')

    if (todas.some(x => x.course_id === r.course_id && !ids.has(x.id) && normNombre(x.nombre) === normNombre(nombre))) {
      return mal(`ya tiene otra edición llamada ${nombre}`)
    }
    if (nombre !== r.edicion_nombre || insD !== r.inscripcion_desde || insH !== r.inscripcion_hasta
        || inicio !== r.inicio || cierre !== r.cierre) {
      cambios.push({ id: r.edicion_id, course_id: r.course_id, nombre,
                     inscripcion_desde: insD, inscripcion_hasta: insH, inicio, cierre })
    }
  }
  if (!cambios.length && !quitar.length) { toast('No hay cambios', 'ok'); return true }
  if (quitar.length) {
    const quedan = filasG.length - quitar.length
    const lista = quitar.map(r => '· ' + r.curso_titulo).join('\n')
    if (!confirm(`Se quitará la edición ${g.nombre} de:\n${lista}\n\n${quedan ? '' : 'No queda ningún curso: la edición deja de existir.\n'}¿Continuar?`)) return false
  }

  if (cambios.length) {

    const { error } = await supabase.from('ediciones').upsert(cambios, { onConflict: 'id' })
    if (error) {
      const msg = error.code === '23505' ? `algún curso ya tiene otra edición llamada "${nombre}".`
                : error.code === '23514' ? 'revisa las fechas: no están en orden.'
                : msgError(error)
      toast('No se guardó ningún cambio: ' + msg, 'wa', 8000); return false
    }
  }
  if (quitar.length) {
    const { error, count } = await supabase.from('ediciones').delete({ count: 'exact' }).in('id', quitar.map(r => r.edicion_id))
    if (error || count !== quitar.length) {
      toast((cambios.length ? 'Los cambios se guardaron, pero ' : '') + 'no se pudo quitar ' +
            (error?.code === '23503' ? 'algún curso: ya tiene alumnos matriculados en esta edición.' : 'algún curso' + (error ? ': ' + msgError(error) : ' (revisa tus permisos).')), 'wa', 8000)
      await abrirPorEdicion()
      return true
    }
  }
  const partes = []
  if (cambios.length) partes.push(`${cambios.length} curso${cambios.length === 1 ? '' : 's'} actualizado${cambios.length === 1 ? '' : 's'}`)
  if (quitar.length)  partes.push(`${quitar.length} quitado${quitar.length === 1 ? '' : 's'}`)
  toast(`Edición ${nombre}: ${partes.join(' y ')}`, 'ok')
  await abrirPorEdicion()
  return true
}

async function abrirPorEdicion() {
  ED.cursoActual = null
  ED.moduloActual = null
  $('editor-cursos').innerHTML = '<div class="loading"><i class="fa-solid fa-spinner fa-spin"></i> Cargando ediciones...</div>'
  const { data, error } = await supabase.rpc('admin_resumen_ediciones')
  if (error) {
    const falta = /admin_resumen_ediciones/i.test(error.message || '') && /not find|does not exist|no existe/i.test(error.message || '')
    $('editor-cursos').innerHTML = `
      <div class="ed-toolbar"><div><button class="ed-back" data-ed="volver"><i class="fa-solid fa-arrow-left"></i> Todos los cursos</button></div></div>
      <div class="empty-state">${falta ? 'La base de datos no está actualizada.' : 'Error: ' + esc(error.message)}</div>`
    return
  }
  renderPorEdicion(data || [])
}

function renderPorEdicion(filas) {

  const grupos = new Map()
  const sinEdicion = []
  for (const r of filas) {
    if (!r.edicion_id) { if (r.matriculados) sinEdicion.push(r); continue }
    const clave = r.edicion_nombre.trim().toUpperCase()
    if (!grupos.has(clave)) grupos.set(clave, { nombre: r.edicion_nombre.trim(), filas: [] })
    grupos.get(clave).filas.push(r)
  }

  const maxInicio = (g) => g.filas.reduce((m, r) => (r.inicio > m ? r.inicio : m), '')
  const lista = [...grupos.values()].sort((a, b) => maxInicio(b).localeCompare(maxInicio(a)) || a.nombre.localeCompare(b.nombre))
  ED.grupos = grupos
  const suma = (rs, k) => rs.reduce((s, r) => s + (r[k] || 0), 0)
  const num = (n, cls = '') => n ? `<span class="${cls}">${n}</span>` : '<span class="pe-cero">0</span>'

  const tabla = (rs, conFechas) => `
    <div class="pe-tabla-wrap"><table class="admin-table pe-tabla">
      <thead><tr>
        <th>Curso</th>${conFechas ? '<th>Inscripción</th><th>Fechas del curso</th>' : ''}
        <th>Alumnos</th><th>En curso</th><th>Aprobados</th><th>Desaprobados</th>
        <th class="sg-th-2l" title="La edición cerró sin que terminaran">No culminaron</th>
        <th>Constancias</th><th></th>
      </tr></thead>
      <tbody>${rs.sort((a, b) => (a.curso_orden ?? 0) - (b.curso_orden ?? 0) || a.curso_titulo.localeCompare(b.curso_titulo)).map(r => {
        const [clase, texto] = conFechas ? estadoEdicion(r) : []
        return `
        <tr>
          <td><strong>${esc(r.curso_titulo)}</strong>
            ${conFechas || !r.curso_activo ? `<div class="pe-estado">${conFechas ? `<span class="sp ${clase}">${esc(texto)}</span>` : ''}${r.curso_activo ? '' : ' <span class="sp sp-oculto">Curso oculto</span>'}</div>` : ''}</td>
          ${conFechas ? `
          <td class="pe-fecha">${fmtDia(r.inscripcion_desde)}<br><span class="pe-al">al</span> ${fmtDia(r.inscripcion_hasta)}</td>
          <td class="pe-fecha">${fmtDia(r.inicio)}<br><span class="pe-al">al</span> ${fmtDia(r.cierre)}</td>` : ''}
          <td>${num(r.matriculados, 'pe-fuerte')}</td>
          <td>${num(r.en_curso)}</td>
          <td>${num(r.aprobados, 'pe-ok')}</td>
          <td>${num(r.desaprobados, 'pe-mal')}</td>
          <td>${num(r.no_culminaron, 'pe-mal')}</td>
          <td>${r.constancias} emitida${r.constancias === 1 ? '' : 's'}
            ${r.por_emitir ? `<div><button class="sg-por-emitir pe-emitir" data-ed="ir-seguimiento" data-id="${esc(r.course_id)}" data-edicion="${esc(r.edicion_id || '__sin__')}" data-emitir="1" title="Ver quiénes esperan su constancia"><i class="fa-solid fa-award"></i> ${r.por_emitir} por emitir</button></div>` : ''}
          </td>
          <td><div class="act-btns pe-acts">
            ${r.matriculados ? `<button class="act-btn ab-ver" data-ed="ir-seguimiento" data-id="${esc(r.course_id)}" data-edicion="${esc(r.edicion_id || '__sin__')}" title="Ver el avance de cada alumno"><i class="fa-solid fa-chart-line"></i> Seguimiento</button>` : ''}
            ${conFechas ? `<button class="act-btn ab-ver" data-ed="cronograma" data-id="${esc(r.edicion_id)}" data-volver="por-edicion" title="Sesiones en vivo, Meet y fechas límite"><i class="fa-regular fa-calendar-check"></i> Cronograma</button>` : ''}
            ${conFechas ? `<button class="act-btn ab-nota" data-ed="ediciones-curso" data-id="${esc(r.course_id)}" title="Ver y editar las ediciones de este curso"><i class="fa-solid fa-pen"></i> Fechas</button>` : ''}
          </div></td>
        </tr>`
      }).join('')}</tbody>
    </table></div>`

  const bloques = lista.map(g => {
    const n = g.filas.length, al = suma(g.filas, 'matriculados'), pe = suma(g.filas, 'por_emitir')
    return `
    <section class="pe-grupo">
      <div class="pe-cab">
        <h4>Edición ${esc(g.nombre)}</h4>
        <span class="pe-res">${n} curso${n === 1 ? '' : 's'} · ${al} alumno${al === 1 ? '' : 's'} · ${suma(g.filas, 'aprobados')} aprobado${suma(g.filas, 'aprobados') === 1 ? '' : 's'}${pe ? ` · <strong class="pe-aviso">${pe} constancia${pe === 1 ? '' : 's'} por emitir</strong>` : ''}</span>
        <span class="pe-botones">
          <button class="btn btn-sm btn-ghost" data-ed="editar-grupo" data-nombre="${esc(g.nombre)}" title="Cambiar el nombre, las fechas o quitar cursos de esta edición"><i class="fa-solid fa-pen"></i> Editar</button>
          <button class="btn btn-sm btn-ghost pe-agregar" data-ed="edicion-varios" data-nombre="${esc(g.nombre)}" title="Crear esta misma edición en otros cursos"><i class="fa-solid fa-plus"></i> Agregar cursos</button>
        </span>
      </div>
      ${tabla(g.filas, true)}
    </section>`
  }).join('')

  const bloqueSin = sinEdicion.length ? `
    <section class="pe-grupo">
      <div class="pe-cab">
        <h4>Matrículas sin edición</h4>
        <span class="pe-res">Alumnos que se matricularon cuando el curso aún no tenía ediciones</span>
      </div>
      ${tabla(sinEdicion, false)}
    </section>` : ''

  $('editor-cursos').innerHTML = `
    <div class="ed-toolbar">
      <div>
        <button class="ed-back" data-ed="volver"><i class="fa-solid fa-arrow-left"></i> Todos los cursos</button>
        <h3>Ediciones</h3>
        <div class="ed-sub">Cada edición con todos sus cursos. Con "Editar" cambias el nombre y las fechas, o quitas cursos; con "Agregar cursos" la sumas a otros cursos.</div>
      </div>
      <button class="btn btn-sm btn-grad" data-ed="edicion-varios"><i class="fa-solid fa-calendar-plus"></i> Nueva edición en varios cursos</button>
    </div>
    ${bloques || bloqueSin ? bloques + bloqueSin
      : '<div class="empty-state"><i class="fa-regular fa-calendar-days"></i>Todavía no hay ediciones. Se crean desde el botón "Ediciones" de cada curso.</div>'}`
}

async function abrirCurso(id) {
  ED.cursoActual = ED.cursos.find(c => c.id === id) || null
  if (!ED.cursoActual) return
  await recargarModulos()
}

async function recargarModulos() {
  const curso = ED.cursoActual
  if (!curso) return
  const { data, error } = await supabase
    .from('modules')
    .select('*, classes(id)')
    .eq('course_id', curso.id)
    .order('orden')
    .order('created_at')
  if (error) { toast('Error cargando módulos: ' + error.message, 'wa'); return }
  ED.modulos = data || []
  renderModulos()
}

function renderModulos() {
  const curso = ED.cursoActual
  const lista = ED.modulos
  const filas = lista.map((m, i) => {
    const nClases = (m.classes || []).length
    return `
    <li class="ed-item${m.visible ? '' : ' ed-oculto'}">
      <div class="ed-flechas">
        <button class="ed-flecha" data-ed="subir-modulo" data-id="${esc(m.id)}" title="Subir" ${i === 0 ? 'disabled' : ''}><i class="fa-solid fa-chevron-up"></i></button>
        <button class="ed-flecha" data-ed="bajar-modulo" data-id="${esc(m.id)}" title="Bajar" ${i === lista.length - 1 ? 'disabled' : ''}><i class="fa-solid fa-chevron-down"></i></button>
      </div>
      <div class="ed-num">${i + 1}</div>
      <div class="ed-main">
        <div class="ed-titulo">${esc(m.titulo)}</div>
        <div class="ed-meta">
          ${m.visible ? '<span class="sp sp-activo">Visible</span>' : '<span class="sp sp-oculto">Oculto</span>'}
          <span>· ${nClases} clase${nClases === 1 ? '' : 's'}</span>
          ${m.descripcion ? `<span>· ${esc(m.descripcion.slice(0, 90))}${m.descripcion.length > 90 ? '…' : ''}</span>` : ''}
        </div>
      </div>
      <div class="ed-acts">
        <button class="act-btn ab-ver" data-ed="abrir-modulo" data-id="${esc(m.id)}"><i class="fa-solid fa-list"></i> Clases</button>
        <button class="act-btn ab-nota" data-ed="editar-modulo" data-id="${esc(m.id)}"><i class="fa-solid fa-pen"></i> Editar</button>
        <button class="act-btn ${m.visible ? 'ab-desactivar' : 'ab-activar'}" data-ed="ver-modulo" data-id="${esc(m.id)}">
          <i class="fa-solid ${m.visible ? 'fa-eye-slash' : 'fa-eye'}"></i> ${m.visible ? 'Ocultar' : 'Mostrar'}</button>
        <button class="act-btn ab-eliminar" data-ed="borrar-modulo" data-id="${esc(m.id)}" title="Eliminar"><i class="fa-solid fa-trash"></i></button>
      </div>
    </li>`
  }).join('')

  $('editor-cursos').innerHTML = `
    <div class="ed-toolbar">
      <div>
        <button class="ed-back" data-ed="volver"><i class="fa-solid fa-arrow-left"></i> Todos los cursos</button>
        <h3>${esc(curso.titulo)}</h3>
        <div class="ed-sub">Módulos del curso, en el orden en que los verá el alumno. Entra a "Clases" para cargar los videos y materiales.</div>
      </div>
      <button class="btn btn-sm btn-grad" data-ed="nuevo-modulo"><i class="fa-solid fa-plus"></i> Nuevo módulo</button>
    </div>
    ${lista.length ? `<ul class="ed-list">${filas}</ul>`
                   : '<div class="empty-state"><i class="fa-solid fa-layer-group"></i>Este curso todavía no tiene módulos</div>'}`
}

function abrirModalModulo(modulo) {
  const nuevo = !modulo
  $('me-titulo').textContent = nuevo ? 'Nuevo módulo' : 'Editar módulo'
  $('me-desc').textContent = ED.cursoActual?.titulo || ''
  $('me-form').innerHTML = `
    <div class="fg">
      <label class="fl" for="fm-titulo">Título del módulo *</label>
      <input class="fi" id="fm-titulo" maxlength="200" placeholder="Ej.: Módulo 2: Gestión del transporte público" value="${esc(modulo?.titulo || '')}"/>
    </div>
    <div class="fg">
      <label class="fl" for="fm-desc">Descripción (opcional)</label>
      <textarea id="fm-desc" maxlength="1000">${esc(modulo?.descripcion || '')}</textarea>
    </div>
    <div class="fg ed-checks">
      <label class="ed-check"><input type="checkbox" id="fm-visible" ${nuevo || modulo.visible ? 'checked' : ''}/>
        <span>Visible para los alumnos<small>Si lo ocultas, sus clases no se ven ni cuentan para el promedio.</small></span></label>
    </div>`
  ED.guardar = () => guardarModulo(modulo)
  abrirModal()
  $('fm-titulo').focus()
}

async function guardarModulo(modulo) {
  const titulo = $('fm-titulo').value.trim()
  if (!titulo) { toast('Escribe el título del módulo', 'wa'); return false }
  const datos = {
    titulo,
    descripcion: $('fm-desc').value.trim() || null,
    visible: $('fm-visible').checked,
  }
  let error
  if (modulo) {
    ({ error } = await supabase.from('modules').update(datos).eq('id', modulo.id))
  } else {
    datos.course_id = ED.cursoActual.id
    datos.orden = Math.max(0, ...ED.modulos.map(m => m.orden || 0)) + 1
    ;({ error } = await supabase.from('modules').insert(datos))
  }
  if (error) { toast('No se pudo guardar: ' + msgError(error), 'wa', 6000); return false }
  toast(modulo ? 'Módulo actualizado' : 'Módulo creado', 'ok')
  await recargarModulos()
  return true
}

async function alternarModulo(id) {
  const m = ED.modulos.find(x => x.id === id)
  if (!m) return
  if (m.visible && !confirm(`¿Ocultar "${m.titulo}"? Sus clases dejarán de verse y no contarán para el promedio. Puedes volver a mostrarlo cuando quieras.`)) return
  const { error } = await supabase.from('modules').update({ visible: !m.visible }).eq('id', id)
  if (error) { toast('No se pudo cambiar: ' + msgError(error), 'wa', 6000); return }
  toast(m.visible ? 'Módulo oculto' : 'Módulo visible', 'ok')
  await recargarModulos()
}

async function borrarModulo(id) {
  const m = ED.modulos.find(x => x.id === id)
  if (!m) return
  const nClases = (m.classes || []).length
  const aviso = nClases
    ? `¿Eliminar "${m.titulo}" y sus ${nClases} clase(s) con sus exámenes? No se puede deshacer.\n\nSi algún alumno ya avanzó en estas clases, la plataforma no lo dejará borrar (en ese caso, ocúltalo).`
    : `¿Eliminar el módulo "${m.titulo}"?`
  if (!confirm(aviso)) return
  const { error, count } = await supabase.from('modules').delete({ count: 'exact' }).eq('id', id)
  if (error)  { toast('No se pudo eliminar: ' + msgError(error), 'wa', 8000); return }
  if (!count) { toast('No se eliminó el módulo (revisa tus permisos).', 'wa', 6000); return }
  toast('Módulo eliminado', 'ok')
  await recargarModulos()
}

const fmtDur = (seg) => {
  seg = Number(seg) || 0
  if (!seg) return ''
  const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60), s = seg % 60
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0')
}

const leerDur = (txt) => {
  const t = String(txt || '').trim()
  if (!t) return 0
  if (!t.includes(':')) return Math.round(Number(t) * 60) || 0
  return t.split(':').map(Number).reduce((acc, n) => acc * 60 + (n || 0), 0)
}

async function abrirModulo(id) {
  ED.moduloActual = ED.modulos.find(m => m.id === id) || null
  if (!ED.moduloActual) return
  await recargarClases()
}

async function recargarClases() {
  const mod = ED.moduloActual
  if (!mod) return

  const { data, error } = await supabase
    .from('classes').select(COLUMNAS_CLASE + ', progress(count)')
    .eq('module_id', mod.id)
    .order('orden').order('created_at')
  if (error) { toast('Error cargando clases: ' + error.message, 'wa'); return }
  ED.clases = await completarContenido(data || [], mod.course_id)

  const ids = ED.clases.map(c => c.id)
  const conteo = {}
  if (ids.length) {
    const { data: qs } = await supabase.from('quiz_questions').select('class_id').in('class_id', ids)
    ;(qs || []).forEach(q => { conteo[q.class_id] = (conteo[q.class_id] || 0) + 1 })
  }
  ED.clases.forEach(c => { c.nPreguntas = conteo[c.id] || 0 })
  renderClases()
}

function iconoVideo(clase) {
  const v = parseVideoUrl(clase.youtube_id)
  if (v?.tipo === 'youtube') return '<i class="fa-brands fa-youtube" style="color:#ff0000" title="Video de YouTube"></i>'
  if (v?.tipo === 'drive')   return '<i class="fa-brands fa-google-drive" style="color:#1fa463" title="Archivo de Drive"></i>'
  return '<i class="fa-solid fa-book-open" style="color:var(--muted)" title="Lectura (sin video)"></i>'
}

function renderClases() {
  const curso = ED.cursoActual, mod = ED.moduloActual, lista = ED.clases
  const filas = lista.map((c, i) => {
    const nRec   = Array.isArray(c.recursos) ? c.recursos.length : 0
    const nQuiz  = c.nPreguntas || 0
    const nAlum  = c.progress?.[0]?.count || 0
    const dur    = fmtDur(c.duracion_seg)
    const video  = parseVideoUrl(c.youtube_id)
    return `
    <li class="ed-item${c.visible ? '' : ' ed-oculto'}">
      <div class="ed-flechas">
        <button class="ed-flecha" data-ed="subir-clase" data-id="${esc(c.id)}" title="Subir" ${i === 0 ? 'disabled' : ''}><i class="fa-solid fa-chevron-up"></i></button>
        <button class="ed-flecha" data-ed="bajar-clase" data-id="${esc(c.id)}" title="Bajar" ${i === lista.length - 1 ? 'disabled' : ''}><i class="fa-solid fa-chevron-down"></i></button>
      </div>
      <div class="ed-num">${i + 1}</div>
      <div class="ed-main">
        <div class="ed-titulo">${iconoVideo(c)} ${esc(c.titulo)}</div>
        <div class="ed-meta">
          ${c.visible ? '<span class="sp sp-activo">Visible</span>' : '<span class="sp sp-oculto">Oculta</span>'}
          ${video?.tipo === 'youtube' && !c.duracion_seg ? '<span class="sp sp-pendiente" title="Sin duración el avance no se puede validar">Sin duración</span>' : ''}
          ${dur ? `<span>· ${dur}</span>` : ''}
          <span>· ${nRec} material${nRec === 1 ? '' : 'es'}</span>
          <span>· ${nQuiz ? nQuiz + ' pregunta' + (nQuiz === 1 ? '' : 's') + ' de examen' : 'sin examen'}</span>
          ${nAlum ? `<span>· ${nAlum} alumno${nAlum === 1 ? '' : 's'} con avance</span>` : ''}
        </div>
      </div>
      <div class="ed-acts">
        <button class="act-btn ab-ver" data-ed="quiz-clase" data-id="${esc(c.id)}"><i class="fa-solid fa-clipboard-question"></i> Examen${nQuiz ? ' (' + nQuiz + ')' : ''}</button>
        <button class="act-btn ab-nota" data-ed="editar-clase" data-id="${esc(c.id)}"><i class="fa-solid fa-pen"></i> Editar</button>
        <button class="act-btn ${c.visible ? 'ab-desactivar' : 'ab-activar'}" data-ed="ver-clase" data-id="${esc(c.id)}">
          <i class="fa-solid ${c.visible ? 'fa-eye-slash' : 'fa-eye'}"></i> ${c.visible ? 'Ocultar' : 'Mostrar'}</button>
        <button class="act-btn ab-eliminar" data-ed="borrar-clase" data-id="${esc(c.id)}" title="Eliminar"><i class="fa-solid fa-trash"></i></button>
      </div>
    </li>`
  }).join('')

  $('editor-cursos').innerHTML = `
    <div class="ed-toolbar">
      <div>
        <button class="ed-back" data-ed="volver-modulos"><i class="fa-solid fa-arrow-left"></i> Módulos de "${esc(curso.titulo)}"</button>
        <h3>${esc(mod.titulo)}</h3>
        <div class="ed-sub">Clases del módulo, en el orden en que las verá el alumno. Cada una puede tener un video, materiales y un examen.</div>
      </div>
      <button class="btn btn-sm btn-grad" data-ed="nueva-clase"><i class="fa-solid fa-plus"></i> Nueva clase</button>
    </div>
    ${lista.length ? `<ul class="ed-list">${filas}</ul>`
                   : '<div class="empty-state"><i class="fa-solid fa-list"></i>Este módulo todavía no tiene clases</div>'}`
}

function filaMaterial(r = {}) {
  return `
    <div class="ed-mat">
      <input class="fi mat-nombre" maxlength="150" placeholder="Nombre (ej.: Guía del módulo)" value="${esc(r.nombre || '')}"/>
      <input class="fi mat-url" placeholder="Enlace de Drive o web" value="${esc(r.url || '')}"/>
      <button type="button" class="ed-flecha mat-quitar" title="Quitar"><i class="fa-solid fa-xmark"></i></button>
    </div>`
}

function abrirModalClase(clase) {
  const nuevo = !clase
  const recursos = Array.isArray(clase?.recursos) ? clase.recursos : []
  $('me-titulo').textContent = nuevo ? 'Nueva clase' : 'Editar clase'
  $('me-desc').textContent = `${ED.cursoActual?.titulo || ''} · ${ED.moduloActual?.titulo || ''}`
  $('me-form').innerHTML = `
    <div class="fg">
      <label class="fl" for="fl-titulo">Título de la clase *</label>
      <input class="fi" id="fl-titulo" maxlength="200" placeholder="Ej.: Sección 1: Conceptos de movilidad" value="${esc(clase?.titulo || '')}"/>
    </div>
    <div class="fg">
      <label class="fl" for="fl-video">Video (enlace de YouTube o de Google Drive)</label>
      <input class="fi" id="fl-video" placeholder="https://youtu.be/...  o  https://drive.google.com/file/d/..." value="${esc(clase?.youtube_id && clase.youtube_id !== 'XXXXXXXXXX' ? clase.youtube_id : '')}"/>
      <div class="ed-nota">Déjalo vacío si la clase es solo lectura o materiales. En YouTube usa videos "No listados" (no "Privados").</div>
      <div id="fl-estado" class="ed-video-estado"></div>
      <div id="fl-preview" class="ed-preview" hidden></div>
    </div>
    <div class="fg" id="fl-dur-wrap">
      <label class="fl" for="fl-dur">Duración del video</label>
      <input class="fi" id="fl-dur" style="max-width:140px" placeholder="mm:ss" value="${esc(fmtDur(clase?.duracion_seg))}"/>
      <div class="ed-nota">Se completa sola con YouTube. Sirve para saber si el alumno vio el video (98 %).</div>
    </div>
    <div class="fg">
      <label class="fl" for="fl-desc">Descripción (opcional)</label>
      <textarea id="fl-desc" maxlength="2000" placeholder="De qué trata la clase, qué debe revisar el alumno...">${esc(clase?.descripcion || '')}</textarea>
    </div>
    <div class="fg">
      <span class="fl">Materiales (PDF, Word, Excel, carpetas de Drive...)</span>
      <div id="fl-mats">${recursos.map(filaMaterial).join('')}</div>
      <button type="button" class="act-btn ab-ver" id="fl-add-mat" style="margin-top:6px"><i class="fa-solid fa-plus"></i> Agregar material</button>
      <div class="ed-nota">Los archivos de Drive deben estar compartidos como "Cualquier persona con el enlace".</div>
    </div>
    ${nuevo ? '' : `
    <div class="fg">
      <label class="fl" for="fl-modulo">Módulo</label>
      <select class="fi" id="fl-modulo">
        ${ED.modulos.map(m => `<option value="${esc(m.id)}" ${m.id === clase.module_id ? 'selected' : ''}>${esc(m.titulo)}</option>`).join('')}
      </select>
      <div class="ed-nota">Cámbialo si quieres mover la clase a otro módulo del curso.</div>
    </div>`}
    <div class="fg ed-checks">
      <label class="ed-check"><input type="checkbox" id="fl-visible" ${nuevo || clase.visible ? 'checked' : ''}/>
        <span>Visible para los alumnos<small>Si la ocultas, no se ve ni cuenta para el promedio. El avance de los alumnos se conserva.</small></span></label>
    </div>`

  $('fl-add-mat').addEventListener('click', () => {
    $('fl-mats').insertAdjacentHTML('beforeend', filaMaterial())
    $('fl-mats').lastElementChild.querySelector('.mat-nombre').focus()
  })
  $('fl-mats').addEventListener('click', (e) => {
    if (e.target.closest('.mat-quitar')) { e.target.closest('.ed-mat').remove(); ED.sucio = true }
  })

  const inp = $('fl-video')
  let t = null
  inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => revisarVideo(false), 500) })
  revisarVideo(true)

  ED.guardar = () => guardarClase(clase)
  abrirModal()
  $('fl-titulo').focus()
}

async function revisarVideo(inicial) {
  const token = ++ED.videoToken
  const raw   = $('fl-video')?.value.trim() || ''
  const v     = parseVideoUrl(raw)
  const est   = $('fl-estado'), prev = $('fl-preview'), durWrap = $('fl-dur-wrap')
  if (!est) return

  durWrap.hidden = v?.tipo !== 'youtube'
  if (!raw) { est.innerHTML = ''; prev.hidden = true; prev.innerHTML = ''; return }
  if (!v)   {
    est.innerHTML = '<span style="color:var(--red)"><i class="fa-solid fa-circle-exclamation"></i> No reconozco el enlace. Pega un enlace de YouTube o de Google Drive.</span>'
    prev.hidden = true; prev.innerHTML = ''; return
  }

  const src = v.tipo === 'youtube'
    ? `https://www.youtube.com/embed/${encodeURIComponent(v.id)}?rel=0`
    : `https://drive.google.com/file/d/${encodeURIComponent(v.id)}/preview`
  if (prev.dataset.src !== src) {
    prev.dataset.src = src
    prev.innerHTML = `<iframe src="${esc(src)}" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe>`
  }
  prev.hidden = false

  if (v.tipo === 'drive') {
    est.innerHTML = `<span style="color:var(--verde)"><i class="fa-brands fa-google-drive"></i> Archivo de Drive.</span>
      <div class="ed-nota"><strong style="color:var(--amber)"><i class="fa-solid fa-triangle-exclamation"></i> Importante:</strong>
      en Drive, el archivo debe estar compartido como <strong>"Cualquier persona con el enlace" → Lector</strong>.
      Si en la vista previa sale "Solicitar acceso", los alumnos tampoco podrán verlo.
      (Los archivos de Google Classroom suelen estar compartidos solo con los alumnos del aula.)<br>
      Drive no informa cuánto se vio: el alumno marcará la clase como completada.</div>`
    return
  }

  est.innerHTML = '<span style="color:var(--muted)"><i class="fa-solid fa-spinner fa-spin"></i> Revisando el video de YouTube...</span>'
  const r = await infoYouTube(v.id)
  if (token !== ED.videoToken || !$('fl-estado')) return
  if (r.error) {
    est.innerHTML = `<span style="color:var(--red)"><i class="fa-solid fa-circle-exclamation"></i> ${esc(r.error)}</span>`
    return
  }
  const durInp = $('fl-dur')
  if (r.duracion && (!inicial || !durInp.value)) durInp.value = fmtDur(r.duracion)
  est.innerHTML = `<span style="color:var(--verde)"><i class="fa-brands fa-youtube"></i> Video de YouTube correcto${r.duracion ? ' · ' + fmtDur(r.duracion) : ''}.</span>`
}

let ytApiPromise = null
function cargarYouTubeAPI() {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (!ytApiPromise) {
    ytApiPromise = new Promise(resolve => {
      const anterior = window.onYouTubeIframeAPIReady
      window.onYouTubeIframeAPIReady = () => { anterior?.(); resolve(window.YT) }
      const s = document.createElement('script')
      s.src = 'https://www.youtube.com/iframe_api'
      document.head.appendChild(s)
    })
  }
  return ytApiPromise
}

async function infoYouTube(videoId) {
  const YT = await cargarYouTubeAPI()
  return new Promise(resolve => {
    const caja = document.createElement('div')
    caja.style.cssText = 'position:absolute;left:-9999px;top:0;width:320px;height:180px'
    const div = document.createElement('div')
    caja.appendChild(div)
    document.body.appendChild(caja)
    let listo = false
    const terminar = (r) => {
      if (listo) return
      listo = true
      try { player.destroy() } catch {   }
      caja.remove()
      resolve(r)
    }
    const player = new YT.Player(div, {
      videoId,
      playerVars: { autoplay: 0, controls: 0 },
      events: {
        onReady: (e) => {
          let intentos = 0
          const leer = () => {
            const d = Math.round(e.target.getDuration?.() || 0)
            if (d > 0 || ++intentos > 15) terminar({ duracion: d })
            else setTimeout(leer, 300)
          }
          leer()
        },
        onError: (e) => {
          const msg = {
            2:   'El enlace del video no es válido.',
            5:   'El video no se puede reproducir en el navegador.',
            100: 'El video no existe, fue borrado o es "Privado". Usa "No listado".',
            101: 'El dueño del video no permite insertarlo en otras páginas. Actívalo en YouTube Studio (Permitir inserción).',
            150: 'El dueño del video no permite insertarlo en otras páginas. Actívalo en YouTube Studio (Permitir inserción).',
          }[e.data] || 'No se pudo revisar el video.'
          terminar({ error: msg })
        },
      },
    })
    setTimeout(() => terminar({ duracion: 0 }), 12000)
  })
}

async function guardarClase(clase) {
  const titulo = $('fl-titulo').value.trim()
  const raw    = $('fl-video').value.trim()
  const video  = parseVideoUrl(raw)
  if (!titulo)        { toast('Escribe el título de la clase', 'wa'); return false }
  if (raw && !video)  { toast('El enlace del video no es de YouTube ni de Google Drive', 'wa'); return false }

  const recursos = []
  for (const fila of document.querySelectorAll('#fl-mats .ed-mat')) {
    const nombre = fila.querySelector('.mat-nombre').value.trim()
    const url    = fila.querySelector('.mat-url').value.trim()
    if (!nombre && !url) continue
    if (!url || urlSegura(url) === '#' || !/^https?:\/\//i.test(url)) {
      toast(`El material "${nombre || 'sin nombre'}" necesita un enlace que empiece con https://`, 'wa', 6000); return false
    }
    recursos.push({ nombre: nombre || 'Material', url, tipo: tipoRecurso(url) })
  }

  const datos = {
    titulo,
    youtube_id:   raw || null,
    duracion_seg: video?.tipo === 'youtube' ? leerDur($('fl-dur').value) : 0,
    descripcion:  $('fl-desc').value.trim() || null,
    recursos,
    visible:      $('fl-visible').checked,
  }

  let error
  if (clase) {
    const nuevoModulo = $('fl-modulo')?.value
    if (nuevoModulo && nuevoModulo !== clase.module_id) {
      const { data: ult } = await supabase.from('classes').select('orden')
        .eq('module_id', nuevoModulo).order('orden', { ascending: false }).limit(1)
      datos.module_id = nuevoModulo
      datos.orden = (ult?.[0]?.orden || 0) + 1
    }
    ;({ error } = await supabase.from('classes').update(datos).eq('id', clase.id))
  } else {
    datos.module_id = ED.moduloActual.id
    datos.orden = Math.max(0, ...ED.clases.map(c => c.orden || 0)) + 1
    ;({ error } = await supabase.from('classes').insert(datos))
  }
  if (error) { toast('No se pudo guardar: ' + msgError(error), 'wa', 6000); return false }

  if (datos.module_id && datos.module_id !== ED.moduloActual.id) {
    toast('Clase movida a "' + (ED.modulos.find(m => m.id === datos.module_id)?.titulo || 'otro módulo') + '"', 'ok', 5000)
  } else {
    toast(clase ? 'Clase actualizada' : 'Clase creada', 'ok')
  }
  if (video?.tipo === 'youtube' && !datos.duracion_seg) {
    toast('Guardada, pero sin duración: el avance de este video no se podrá validar. Escribe la duración (mm:ss).', 'wa', 8000)
  }
  await recargarClases()
  return true
}

async function alternarClase(id) {
  const c = ED.clases.find(x => x.id === id)
  if (!c) return
  if (c.visible && !confirm(`¿Ocultar "${c.titulo}"? Los alumnos no la verán y no contará para el promedio. Su avance se conserva y puedes volver a mostrarla.`)) return
  const { error } = await supabase.from('classes').update({ visible: !c.visible }).eq('id', id)
  if (error) { toast('No se pudo cambiar: ' + msgError(error), 'wa', 6000); return }
  toast(c.visible ? 'Clase oculta' : 'Clase visible', 'ok')
  await recargarClases()
}

async function borrarClase(id) {
  const c = ED.clases.find(x => x.id === id)
  if (!c) return
  const nAlum = c.progress?.[0]?.count || 0
  if (nAlum > 0) {
    toast(`${nAlum} alumno(s) ya avanzaron en esta clase, no se puede borrar. Usa "Ocultar".`, 'wa', 7000)
    return
  }
  const nQuiz = c.nPreguntas || 0
  if (!confirm(`¿Eliminar la clase "${c.titulo}"${nQuiz ? ` y sus ${nQuiz} pregunta(s) de examen` : ''}? No se puede deshacer.`)) return
  const { error, count } = await supabase.from('classes').delete({ count: 'exact' }).eq('id', id)
  if (error)  { toast('No se pudo eliminar: ' + msgError(error), 'wa', 8000); return }
  if (!count) { toast('No se eliminó la clase (revisa tus permisos).', 'wa', 6000); return }
  toast('Clase eliminada', 'ok')
  await recargarClases()
}

const LETRAS = ['A', 'B', 'C', 'D']
let uidPregunta = 0

function bloquePregunta(p = {}) {
  const uid  = ++uidPregunta
  const opc  = Array.isArray(p.opciones) ? p.opciones : []
  return `
    <div class="ed-preg" data-id="${esc(p.id || '')}">
      <div class="ed-preg-cab">
        <strong class="ed-preg-num">Pregunta</strong>
        <span class="ed-preg-acts">
          <button type="button" class="ed-flecha" data-q="subir" title="Subir"><i class="fa-solid fa-chevron-up"></i></button>
          <button type="button" class="ed-flecha" data-q="bajar" title="Bajar"><i class="fa-solid fa-chevron-down"></i></button>
          <button type="button" class="ed-flecha" data-q="quitar" title="Quitar pregunta"><i class="fa-solid fa-xmark"></i></button>
        </span>
      </div>
      <textarea class="fq-texto" rows="2" maxlength="1000" placeholder="Escribe la pregunta...">${esc(p.pregunta || '')}</textarea>
      <div class="ed-opcs">
        ${LETRAS.map((l, i) => `
          <label class="ed-opc" title="Marca la respuesta correcta">
            <input type="radio" name="fq-ok-${uid}" value="${i}" ${p.respuesta_correcta === i ? 'checked' : ''}/>
            <span class="ed-letra">${l}</span>
            <input class="fi fq-opcion" maxlength="400" placeholder="Opción ${l}${i >= 2 ? ' (opcional)' : ''}" value="${esc(opc[i] ?? '')}"/>
          </label>`).join('')}
      </div>
    </div>`
}

function renumerarPreguntas() {
  const bloques = [...document.querySelectorAll('#fq-lista .ed-preg')]
  bloques.forEach((b, i) => {
    b.querySelector('.ed-preg-num').textContent = `Pregunta ${i + 1}`
    b.querySelector('[data-q="subir"]').disabled = i === 0
    b.querySelector('[data-q="bajar"]').disabled = i === bloques.length - 1
  })
  const vacio = $('fq-vacio')
  if (vacio) vacio.hidden = bloques.length > 0
}

async function abrirModalQuiz(clase) {
  if (!clase) return
  $('me-titulo').textContent = 'Examen de la clase'
  $('me-desc').textContent = clase.titulo
  $('me-form').innerHTML = '<div class="loading"><i class="fa-solid fa-spinner fa-spin"></i> Cargando preguntas...</div>'
  ED.guardar = null
  abrirModal()

  const [{ data: preguntas, error }, { count: rendidos }] = await Promise.all([
    supabase.rpc('admin_quiz_preguntas', { p_class_id: clase.id }),
    supabase.from('quiz_results').select('id', { count: 'exact', head: true }).eq('class_id', clase.id),
  ])
  if (!$('modal-editor').classList.contains('open')) return
  if (error) {
    $('me-form').innerHTML = `<div class="empty-state">No se pudieron cargar las preguntas: ${esc(error.message)}</div>`
    return
  }
  const originales = preguntas || []

  $('me-form').innerHTML = `
    ${rendidos ? `
      <div class="ed-aviso">
        <i class="fa-solid fa-triangle-exclamation"></i>
        <div><strong>${rendidos} alumno${rendidos === 1 ? ' ya rindió' : 's ya rindieron'} este examen.</strong>
        Sus notas se mantienen. Si cambias las preguntas, el cambio solo aplica a quienes todavía no lo rinden.</div>
      </div>` : ''}
    <div class="ed-nota" style="margin:0 0 12px">
      Escribe cada pregunta, sus opciones (mínimo 2, máximo 4) y <strong>marca con el círculo la respuesta correcta</strong>.
      La nota se calcula sobre 20. El alumno tiene 2 intentos y queda la mayor nota.
    </div>
    <div class="fq-import">
      <span><i class="fa-solid fa-file-excel"></i> ¿Tienes las preguntas en Excel?</span>
      <button type="button" class="act-btn ab-ver" id="fq-importar"><i class="fa-solid fa-file-import"></i> Importar desde Excel</button>
      <button type="button" class="act-btn ab-nota" id="fq-plantilla"><i class="fa-solid fa-download"></i> Descargar plantilla</button>
      <input type="file" id="fq-archivo" accept=".xlsx,.xls,.csv,.ods" hidden/>
    </div>
    <div id="fq-import-res" class="fq-import-res" hidden></div>
    <div id="fq-lista">${originales.map(bloquePregunta).join('')}</div>
    <div id="fq-vacio" class="empty-state" style="padding:24px" ${originales.length ? 'hidden' : ''}>
      Esta clase no tiene examen. Agrega la primera pregunta.</div>
    <button type="button" class="act-btn ab-ver" id="fq-agregar" style="margin-top:8px">
      <i class="fa-solid fa-plus"></i> Agregar pregunta</button>`
  renumerarPreguntas()

  $('fq-agregar').addEventListener('click', () => {
    $('fq-lista').insertAdjacentHTML('beforeend', bloquePregunta())
    renumerarPreguntas()
    ED.sucio = true
    const ult = $('fq-lista').lastElementChild
    ult.scrollIntoView({ behavior: 'smooth', block: 'center' })
    ult.querySelector('.fq-texto').focus()
  })
  $('fq-lista').addEventListener('click', (e) => {
    const b = e.target.closest('[data-q]')
    if (!b) return
    const bloque = b.closest('.ed-preg')
    if (b.dataset.q === 'quitar') {
      const txt = bloque.querySelector('.fq-texto').value.trim()
      if (txt && !confirm('¿Quitar esta pregunta?')) return
      bloque.remove()
    } else if (b.dataset.q === 'subir' && bloque.previousElementSibling) {
      bloque.parentNode.insertBefore(bloque, bloque.previousElementSibling)
    } else if (b.dataset.q === 'bajar' && bloque.nextElementSibling) {
      bloque.parentNode.insertBefore(bloque.nextElementSibling, bloque)
    }
    ED.sucio = true
    renumerarPreguntas()
  })

  $('fq-plantilla').addEventListener('click', descargarPlantillaQuiz)
  $('fq-importar').addEventListener('click', () => $('fq-archivo').click())
  $('fq-archivo').addEventListener('change', async (e) => {
    const archivo = e.target.files?.[0]
    e.target.value = ''
    if (archivo) await importarQuiz(archivo)
  })
  $('fq-import-res').addEventListener('click', (e) => {
    const b = e.target.closest('[data-imp]')
    if (b) aplicarImport(b.dataset.imp)
  })

  ED.guardar = () => guardarQuiz(clase, originales)
}

const sinTildes = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

function leerPreguntasDeFilas(filas, filaBase = 0) {
  const limpia = (v) => String(v ?? '').replace(/\s+/g, ' ').trim()
  const preguntas = [], errores = []

  let col = { preg: 0, opc: [1, 2, 3, 4], ok: 5 }, inicio = 0
  const iTit = filas.slice(0, 10).findIndex(f => f.some(c => /^(n[°ºo.]?\s*)?pregunta/.test(sinTildes(c))))
  if (iTit >= 0) {
    const t = filas[iTit].map(sinTildes)
    const buscar = (re) => t.findIndex(c => re.test(c))
    const preg = buscar(/^(n[°ºo.]?\s*)?pregunta/)
    const ok = buscar(/correct|respuesta|clave/)
    const opc = ['a', 'b', 'c', 'd'].map((l, k) => {
      const i = t.findIndex(c => new RegExp(`^(opcion|alternativa|respuesta)?\\s*${l}\\)?$`).test(c))
      return i >= 0 ? i : preg + 1 + k
    })
    col = { preg, opc, ok: ok >= 0 && !opc.includes(ok) ? ok : Math.max(...opc) + 1 }
    inicio = iTit + 1
  }
  filas.slice(inicio).forEach((f, k) => {
    const nFila = filaBase + inicio + k + 1
    const pregunta = limpia(f[col.preg])
    const opciones = col.opc.map(i => limpia(f[i]))
    const marca = limpia(f[col.ok])
    if (!pregunta && opciones.every(o => !o)) return
    const err = (m) => errores.push(`Fila ${nFila}: ${m}`)
    if (!pregunta) return err('falta la pregunta')
    if (pregunta.length > 1000) return err('la pregunta pasa de 1000 caracteres')
    if (opciones.filter(Boolean).length < 2) return err('necesita al menos 2 opciones')
    if (opciones.some(o => o.length > 400)) return err('una opción pasa de 400 caracteres')
    let correcta = -1
    const m = sinTildes(marca).replace(/^(opcion|alternativa)\s*/, '').replace(/[).]$/, '')
    if (/^[a-d]$/.test(m)) correcta = 'abcd'.indexOf(m)
    else if (/^[1-4]$/.test(m)) correcta = Number(m) - 1
    else if (m) correcta = opciones.findIndex(o => o && sinTildes(o) === sinTildes(marca))
    if (!marca) return err('falta indicar la respuesta correcta')
    if (correcta < 0) return err(`no se reconoce la respuesta correcta «${marca}» (usa A, B, C o D)`)
    if (!opciones[correcta]) return err(`la respuesta correcta (${'ABCD'[correcta]}) está vacía`)
    preguntas.push({ pregunta, opciones, respuesta_correcta: correcta })
  })
  return { preguntas, errores }
}

async function importarQuiz(archivo) {
  const res = $('fq-import-res')
  res.hidden = false
  res.className = 'fq-import-res'
  res.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Leyendo el archivo...'
  try {
    const XLSX = await import('../vendor/sheetjs-0.20.3/xlsx.mjs')
    const libro = XLSX.read(await archivo.arrayBuffer(), { type: 'array' })

    const nombre = libro.SheetNames.find(n => !/instruc/i.test(n)) || libro.SheetNames[0]
    const hoja = libro.Sheets[nombre]
    const filas = hoja?.['!ref'] ? XLSX.utils.sheet_to_json(hoja, { header: 1, defval: '', raw: false, blankrows: true }) : []
    const r = leerPreguntasDeFilas(filas, hoja?.['!ref'] ? XLSX.utils.decode_range(hoja['!ref']).s.r : 0)
    if (!r.preguntas.length) {
      res.classList.add('fq-import-mal')
      res.innerHTML = `<strong>No se encontraron preguntas válidas en «${esc(archivo.name)}».</strong>
        ${listaErrores(r.errores)}
        <div class="fq-import-acts"><button type="button" class="act-btn ab-nota" data-imp="cancelar">Cerrar</button></div>`
      return
    }
    ED.importPend = { ...r, archivo: archivo.name }
    const hay = document.querySelectorAll('#fq-lista .ed-preg').length
    if (!hay) { aplicarImport('agregar'); return }
    res.innerHTML = `<strong>${r.preguntas.length} pregunta${r.preguntas.length === 1 ? '' : 's'} en «${esc(archivo.name)}».</strong>
      Esta clase ya tiene ${hay} pregunta${hay === 1 ? '' : 's'}. ¿Qué hago con ellas?
      ${listaErrores(r.errores)}
      <div class="fq-import-acts">
        <button type="button" class="act-btn ab-activar" data-imp="reemplazar"><i class="fa-solid fa-arrows-rotate"></i> Reemplazarlas</button>
        <button type="button" class="act-btn ab-ver" data-imp="agregar"><i class="fa-solid fa-plus"></i> Agregar al final</button>
        <button type="button" class="act-btn ab-nota" data-imp="cancelar">Cancelar</button>
      </div>`
  } catch (e) {
    res.classList.add('fq-import-mal')
    res.innerHTML = `<strong>No se pudo leer el archivo.</strong> Usa un Excel (.xlsx) como el de la plantilla. <span class="fq-det">${esc(e.message || '')}</span>
      <div class="fq-import-acts"><button type="button" class="act-btn ab-nota" data-imp="cancelar">Cerrar</button></div>`
  }
}

function aplicarImport(modo) {
  const pend = ED.importPend
  ED.importPend = null
  if (modo === 'cancelar' || !pend) { $('fq-import-res').hidden = true; return }
  if (modo === 'reemplazar') $('fq-lista').innerHTML = ''
  $('fq-lista').insertAdjacentHTML('beforeend', pend.preguntas.map(bloquePregunta).join(''))
  renumerarPreguntas()
  ED.sucio = true
  mostrarResultadoImport(pend, modo)
}

function mostrarResultadoImport(pend, modo) {
  const res = $('fq-import-res')
  const n = pend.preguntas.length
  res.className = 'fq-import-res ' + (pend.errores.length ? 'fq-import-aviso' : 'fq-import-ok')
  res.innerHTML = `<strong><i class="fa-solid fa-check"></i> ${modo === 'reemplazar' ? 'Se reemplazaron las preguntas por' : 'Se agregaron'} ${n} pregunta${n === 1 ? '' : 's'} de «${esc(pend.archivo)}».</strong>
    Revísalas y pulsa <strong>Guardar</strong> para que queden en el examen.
    ${pend.errores.length ? `<div style="margin-top:6px">Estas filas <strong>no</strong> se importaron (corrígelas en el Excel o agrégalas a mano):</div>${listaErrores(pend.errores)}` : ''}`
  res.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
}

function listaErrores(errores) {
  if (!errores.length) return ''
  const max = 12
  return `<ul class="fq-errores">${errores.slice(0, max).map(e => `<li>${esc(e)}</li>`).join('')}
    ${errores.length > max ? `<li>... y ${errores.length - max} más</li>` : ''}</ul>`
}

async function descargarPlantillaQuiz(e) {
  const restaurar = cargando(e.currentTarget, 'Preparando...')
  try {
    const XLSX = await import('../vendor/sheetjs-0.20.3/xlsx.mjs')
    const hoja = XLSX.utils.aoa_to_sheet([
      ['Pregunta', 'Opción A', 'Opción B', 'Opción C', 'Opción D', 'Correcta'],
      ['¿Qué modo de transporte emite menos CO2 por pasajero?', 'Automóvil particular', 'Bicicleta', 'Taxi', 'Motocicleta', 'B'],
      ['La movilidad sostenible prioriza a los peatones.', 'Verdadero', 'Falso', '', '', 'A'],
    ])
    hoja['!cols'] = [{ wch: 60 }, { wch: 28 }, { wch: 28 }, { wch: 28 }, { wch: 28 }, { wch: 10 }]
    const instr = XLSX.utils.aoa_to_sheet([
      ['Cómo llenar la plantilla'],
      ['1. Una fila por pregunta, en el orden en que deben salir (en el examen se barajan).'],
      ['2. Entre 2 y 4 opciones. Las opciones C y D pueden quedar vacías (por ejemplo, Verdadero / Falso).'],
      ['3. En "Correcta" escribe la letra de la respuesta correcta: A, B, C o D.'],
      ['4. Borra las dos filas de ejemplo y no cambies los títulos de la primera fila.'],
      ['5. En el panel: Examen de la clase > Importar desde Excel. Revisa las preguntas y pulsa Guardar.'],
    ])
    instr['!cols'] = [{ wch: 100 }]
    const libro = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(libro, hoja, 'Preguntas')
    XLSX.utils.book_append_sheet(libro, instr, 'Instrucciones')
    XLSX.writeFile(libro, 'plantilla-examen.xlsx')
  } catch (err) {
    toast('No se pudo crear la plantilla: ' + (err.message || err), 'wa')
  } finally {
    restaurar()
  }
}

async function guardarQuiz(clase, originales) {

  const preguntas = []
  const bloques = [...document.querySelectorAll('#fq-lista .ed-preg')]
  for (const [i, b] of bloques.entries()) {
    const texto = b.querySelector('.fq-texto').value.trim()
    const campos = [...b.querySelectorAll('.fq-opcion')].map(x => x.value.trim())
    const marcada = b.querySelector('input[type="radio"]:checked')
    const n = i + 1
    if (!texto) { toast(`La pregunta ${n} está vacía`, 'wa'); return false }

    const opciones = [], mapa = {}
    campos.forEach((v, k) => { if (v) { mapa[k] = opciones.length; opciones.push(v) } })
    if (opciones.length < 2) { toast(`La pregunta ${n} necesita al menos 2 opciones`, 'wa'); return false }
    if (!marcada) { toast(`Marca la respuesta correcta de la pregunta ${n}`, 'wa'); return false }
    const correcta = mapa[Number(marcada.value)]
    if (correcta === undefined) { toast(`En la pregunta ${n}, la respuesta marcada está vacía`, 'wa'); return false }

    preguntas.push({ id: b.dataset.id || null, pregunta: texto, opciones, respuesta_correcta: correcta, orden: n })
  }

  const quedan  = new Set(preguntas.filter(p => p.id).map(p => p.id))
  const borrar  = originales.filter(o => !quedan.has(o.id)).map(o => o.id)
  const puntos  = preguntas.length ? Math.round(20 / preguntas.length) : 0
  const ops = []
  if (borrar.length) ops.push(supabase.from('quiz_questions').delete().in('id', borrar))
  for (const p of preguntas) {
    const datos = { pregunta: p.pregunta, opciones: p.opciones, respuesta_correcta: p.respuesta_correcta, orden: p.orden, puntos }
    ops.push(p.id
      ? supabase.from('quiz_questions').update(datos).eq('id', p.id)
      : supabase.from('quiz_questions').insert({ ...datos, class_id: clase.id }))
  }
  const res = await Promise.all(ops)
  const fallo = res.find(r => r.error)
  if (fallo) {
    toast('No se pudo guardar todo el examen: ' + msgError(fallo.error) + '. Vuelve a abrirlo para revisar.', 'wa', 8000)
    await recargarClases()
    return false
  }

  toast(preguntas.length ? `Examen guardado (${preguntas.length} pregunta${preguntas.length === 1 ? '' : 's'})` : 'Examen eliminado', 'ok')
  await recargarClases()
  return true
}

async function mover(lista, id, delta, tabla, recargar) {
  const i = lista.findIndex(x => x.id === id)
  const j = i + delta
  if (i < 0 || j < 0 || j >= lista.length) return
  const nueva = [...lista]
  ;[nueva[i], nueva[j]] = [nueva[j], nueva[i]]
  const cambios = nueva
    .map((x, k) => ({ id: x.id, orden: k + 1, antes: x.orden }))
    .filter(x => x.orden !== x.antes)
  const resultados = await Promise.all(
    cambios.map(x => supabase.from(tabla).update({ orden: x.orden }).eq('id', x.id))
  )
  const fallo = resultados.find(r => r.error)
  if (fallo) toast('No se pudo cambiar el orden: ' + msgError(fallo.error), 'wa', 6000)
  await recargar()
}

function abrirModal() {
  ED.sucio = false
  $('modal-editor').classList.add('open')
}

function cerrarModal(forzar = false) {
  if (!$('modal-editor').classList.contains('open')) return
  if (!forzar && ED.sucio && !confirm('Tienes cambios sin guardar. ¿Salir sin guardar?')) return
  $('modal-editor').classList.remove('open')
  $('modal-editor').querySelector('.modal').classList.remove('modal-varios')
  ED.guardar = null
  ED.videoToken++
  $('me-form').innerHTML = ''
}

initEditor()
