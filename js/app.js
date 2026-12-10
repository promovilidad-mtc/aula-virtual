import {
  supabase, cerrarSesion, getUsuario, getPerfil, getPerfilORecrear, actualizarPerfil,
  loginConGoogle,
  getCursos, getCurso, getModulos, getClasesDelCurso, completarContenido,
  getProgreso, getMisClases, getMiResultado, registrarAvance, reiniciarCurso,
  abrirQuiz, getMisIntentosQuiz, getNotasIntentos, calificarQuiz, guardarRespuestasQuiz, finalizarMisQuizzesVencidos,
  entregarTrabajo, getExamen, enviarConsulta, getConsultas,
  getMisMatriculas, getMatricula, matricularse, marcarEnProgreso, getEdicionesCursos, getCronograma,
  getCertificado, descargarConstancia,
  enviarConsultaGeneral, getConsultasGenerales, getConsultasRespondidas, marcarAvisosVistos
} from './supabase.js?v=202612101830'

import {
  esc, urlSegura, toast, initials, formatFecha,
  PERFIL_LABELS, cargando, traducirErrorAuth, parseVideoUrl,
  mostrarCarga, ocultarCarga, portadaUrl, MUNICIPALIDADES,
  fmtDia, situacionMatricula, hoyLima
} from './utils.js?v=202612101830'

import {
  htmlMes, diaTexto, hhmm, horasTexto, enlaceOk, enlaceGoogle, ordenEventos, sumarDias,
} from './calendario.js?v=202612101830'

const STATE = {
  usuario: null, perfil: null,
  cursoActual: null, moduloActual: null, claseActual: null,
  modulos: [], todasClases: [], clases: [], progreso: [],
  estados: new Map(), resultado: null, trabajo: null,
  cursoParaMatricular: null,
  quizPreguntas: [], quizRespuestas: [],
  quizPreguntaActual: 0, quizOpcionSeleccionada: null, quizTerminado: false, quizAvanzando: false,
  timerInterval: null, timerSegundos: 600,

  player: null, videoInterval: null, seguimiento: null, cargaId: 0,
}

const NOTA_MINIMA = 12
const GUARDAR_CADA_SEG = 15
const UMBRAL_COMPLETADO = 0.98
const MARGEN_MIN_SEG = 10

const minimoParaCompletar = (dur) =>
  Math.min(Math.ceil(dur * UMBRAL_COMPLETADO), Math.max(dur - MARGEN_MIN_SEG, Math.ceil(dur * 0.9)))

function initLanding() {

  supabase.auth.getSession().then(({ data: { session } }) => {
    if (session) window.location.href = 'catalogo.html'
  })

  const err = new URLSearchParams(location.hash.slice(1)).get('error_description')
           || new URLSearchParams(location.search).get('error_description')
  if (err) toast('No se pudo ingresar con Google: ' + err, 'wa', 7000)

  document.getElementById('btn-google')?.addEventListener('click', async (e) => {
    const restaurar = cargando(e.currentTarget, 'Conectando con Google...')
    const { error } = await loginConGoogle()
    if (error) { restaurar(); toast(traducirErrorAuth(error), 'wa', 6000) }

  })
}

const CAMPOS_OBLIGATORIOS = ['perfil', 'full_name', 'dni', 'cargo', 'institucion']
const perfilCompleto = (p) => CAMPOS_OBLIGATORIOS.every(c => p?.[c] && String(p[c]).trim())

async function initPerfil() {
  const usuario = await getUsuario()
  if (!usuario) { window.location.href = 'index.html'; return }
  let perfil = await getPerfilORecrear(usuario.id)
  if (!perfil) {
    ocultarCarga()
    toast('No encontramos tu perfil. Intenta ingresar de nuevo.', 'wa', 6000)
    setTimeout(cerrarSesion, 2500); return
  }
  if (perfil.es_admin || perfil.es_profesor) { window.location.href = 'admin.html'; return }

  const meta     = usuario.user_metadata || {}
  const completo = perfilCompleto(perfil)
  const $ = (id) => document.getElementById(id)

  $('pf-email').textContent = usuario.email
  const nombreBase = perfil.full_name || meta.full_name || meta.name || ''
  $('pf-initials').textContent = initials(nombreBase)
  const foto = meta.avatar_url || meta.picture
  if (foto) { $('pf-avatar').src = foto; $('pf-avatar').hidden = false; $('pf-initials').hidden = true }

  if (completo) {
    $('pf-titulo').textContent = 'Mi perfil'
    $('pf-intro').hidden = true
    $('btn-guardar-txt').textContent = 'Guardar cambios'
    if (perfil.estado === 'activo') $('btn-volver').hidden = false
  }

  if (perfil.perfil) {
    $('sec-perfil').hidden = true
    $('sec-perfil-fijo').hidden = false
    $('pf-perfil-label').textContent = PERFIL_LABELS[perfil.perfil] || perfil.perfil
  }

  const avisos = {
    pendiente: completo ? ['fa-hourglass-half', 'Tu solicitud está en revisión. Puedes corregir tus datos mientras tanto.'] : null,
    rechazado: ['fa-circle-xmark', 'Tu solicitud no fue aprobada. Corrige tus datos o comunícate con el equipo PROMOVILIDAD.'],
    inactivo:  ['fa-ban', 'Tu cuenta está desactivada. Comunícate con el equipo PROMOVILIDAD.'],
  }
  const aviso = avisos[perfil.estado]
  if (aviso) {
    $('pf-estado').hidden = false
    $('pf-estado').innerHTML = `<i class="fa-solid ${aviso[0]}"></i><span>${esc(aviso[1])}</span>`
  }

  const campos = {
    'f-nombre': nombreBase, 'f-dni': perfil.dni, 'f-fecha': perfil.fecha_nacimiento,
    'f-lugar': perfil.lugar_nacimiento, 'f-cargo': perfil.cargo,
    'f-ciudad': perfil.ciudad, 'f-dpto': perfil.departamento, 'f-tel': perfil.telefono,
  }
  Object.entries(campos).forEach(([id, v]) => { if ($(id) && v) $(id).value = v })

  const selInst = $('f-inst-sel'), txtInst = $('f-inst')
  const otra = selInst.querySelector('option[value="__otra"]')
  MUNICIPALIDADES.forEach(m => {
    const op = document.createElement('option')
    op.value = m.nombre
    op.textContent = m.nombre + (m.nombre.includes(m.ciudad) ? '' : ` (${m.ciudad})`)
    selInst.insertBefore(op, otra)
  })
  const normal = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
  const muniGuardada = MUNICIPALIDADES.find(m => normal(m.nombre) === normal(perfil.institucion))
  if (muniGuardada) selInst.value = muniGuardada.nombre
  else if (perfil.institucion) { selInst.value = '__otra'; txtInst.value = perfil.institucion; txtInst.hidden = false }
  selInst.addEventListener('change', () => {
    const esOtra = selInst.value === '__otra'
    txtInst.hidden = !esOtra
    if (esOtra) { txtInst.focus(); return }
    const m = MUNICIPALIDADES.find(x => x.nombre === selInst.value)
    if (m) { $('f-ciudad').value = m.ciudad; $('f-dpto').value = m.dpto }
  })

  ocultarCarga()
  $('f-dni')?.addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, '') })
  $('f-tel')?.addEventListener('input', (e) => { e.target.value = e.target.value.replace(/[^\d+ ]/g, '') })

  document.querySelectorAll('#pf-opciones input[name="perfil"]').forEach(r => {
    r.addEventListener('change', () => {
      document.querySelectorAll('#pf-opciones .pf-row').forEach(l => {
        l.classList.toggle('sel', l.querySelector('input').checked)
      })
    })
  })

  $('btn-salir')?.addEventListener('click', cerrarSesion)

  $('btn-guardar')?.addEventListener('click', async (e) => {
    const val = (id) => $(id)?.value.trim() || ''
    const datos = {
      full_name:        val('f-nombre'),
      dni:              val('f-dni'),
      fecha_nacimiento: val('f-fecha') || null,
      lugar_nacimiento: val('f-lugar') || null,
      cargo:            val('f-cargo'),
      institucion:      val('f-inst-sel') === '__otra' ? val('f-inst') : val('f-inst-sel'),
      ciudad:           val('f-ciudad') || null,
      departamento:     val('f-dpto') || null,
      telefono:         val('f-tel').replace(/\s+/g, '') || null,
    }
    if (!perfil.perfil) {
      const elegido = document.querySelector('#pf-opciones input[name="perfil"]:checked')?.value
      if (!elegido) { toast('Elige a qué perfil perteneces', 'wa'); return }
      datos.perfil = elegido
    }
    if (val('f-inst-sel') === '__otra' && !datos.institucion) {
      toast('Escribe el nombre de tu institución', 'wa'); txtInst.focus(); return
    }
    if (!datos.full_name || !datos.dni || !datos.cargo || !datos.institucion) {
      toast('Completa todos los campos obligatorios (*)', 'wa'); return
    }
    if (!/^\d{8,12}$/.test(datos.dni)) { toast('DNI/CE debe tener entre 8 y 12 dígitos', 'wa'); return }
    if (!datos.telefono) { toast('Escribe tu número de celular', 'wa'); return }
    if (!/^\+?\d{9,15}$/.test(datos.telefono)) { toast('El celular debe tener entre 9 y 15 dígitos', 'wa'); return }

    const restaurar = cargando(e.currentTarget, 'Guardando...')
    const { error } = await actualizarPerfil(usuario.id, datos)
    restaurar()
    if (error) {
      const msg = /profiles_dni_key|duplicate/i.test(error.message)
        ? 'Ese DNI ya está registrado en otra cuenta. Si es tuyo, comunícate con el equipo PROMOVILIDAD.'
        : error.message
      toast(msg, 'wa', 7000); return
    }

    perfil = { ...perfil, ...datos }
    if (perfil.estado === 'activo') toast('Datos actualizados', 'ok')
    else window.location.href = 'pendiente.html'
  })
}

async function initPendiente() {
  const usuario = await getUsuario()
  if (!usuario) { window.location.href = 'index.html'; return }
  const perfil = await getPerfilORecrear(usuario.id)
  if (!perfil) { await cerrarSesion(); return }
  if (perfil.es_admin || perfil.es_profesor)            { window.location.href = 'admin.html';    return }
  if (!perfilCompleto(perfil))    { window.location.href = 'perfil.html';   return }
  if (perfil.estado === 'activo') { window.location.href = 'catalogo.html'; return }

  document.getElementById('pend-perfil').textContent = PERFIL_LABELS[perfil.perfil] || perfil.perfil
  document.getElementById('pend-email').textContent  = usuario.email

  if (perfil.estado === 'rechazado' || perfil.estado === 'inactivo') {
    const rechazado = perfil.estado === 'rechazado'
    document.getElementById('pend-icono').innerHTML = `<i class="fa-solid ${rechazado ? 'fa-circle-xmark' : 'fa-ban'}"></i>`
    document.getElementById('pend-titulo').textContent = rechazado ? 'Solicitud no aprobada' : 'Cuenta desactivada'
    document.getElementById('pend-texto').textContent = rechazado
      ? 'No pudimos verificar tus datos. Corrígelos o comunícate con el equipo PROMOVILIDAD.'
      : 'Tu cuenta fue desactivada. Comunícate con el equipo PROMOVILIDAD para reactivarla.'
    document.getElementById('pend-pasos').hidden = true
  }
  ocultarCarga()

  document.getElementById('btn-salir')?.addEventListener('click', cerrarSesion)
  document.getElementById('btn-revisar')?.addEventListener('click', async (e) => {
    const restaurar = cargando(e.currentTarget, 'Revisando...')
    const p = await getPerfil(usuario.id)
    restaurar()
    if (p?.estado === 'activo') {
      toast('¡Tu cuenta ya está activa!', 'ok')
      setTimeout(() => { window.location.href = 'catalogo.html' }, 900)
    } else {
      toast('Tu solicitud sigue en revisión. Vuelve a intentarlo más tarde.')
    }
  })
}

async function exigirAlumnoActivo() {
  const usuario = await getUsuario()
  if (!usuario) { window.location.href = 'index.html'; return null }

  const perfil = await getPerfilORecrear(usuario.id)
  if (!perfil) { await cerrarSesion(); return null }
  if (perfil.es_admin || perfil.es_profesor) { window.location.href = 'admin.html'; return null }

  if (!perfilCompleto(perfil))    { window.location.href = 'perfil.html';    return null }
  if (perfil.estado !== 'activo') { window.location.href = 'pendiente.html'; return null }

  STATE.usuario = usuario
  STATE.perfil  = perfil
  setTimeout(initCampanita, 0)
  return { usuario, perfil }
}

async function initCatalogo() {
  const sesion = await exigirAlumnoActivo()
  if (!sesion) return
  const { usuario, perfil } = sesion

  const label = PERFIL_LABELS[perfil.perfil] || perfil.perfil || ''
  document.getElementById('cat-initials').textContent  = initials(perfil.full_name)
  document.getElementById('cat-nombre').textContent    = perfil.full_name || usuario.email
  document.getElementById('cat-perfil').textContent    = label
  document.getElementById('cat-subtitulo').textContent = `Cursos disponibles para ${label}`
  const nombre1 = (perfil.full_name || '').trim().split(/\s+/)[0]
  document.getElementById('cat-saludo').textContent = nombre1 ? `Hola, ${nombre1}` : 'Hola'
  document.getElementById('btn-salir')?.addEventListener('click', cerrarSesion)

  const cerrarModal = () => {
    document.getElementById('modal-overlay').classList.remove('open')
    STATE.cursoParaMatricular = null
  }
  document.getElementById('modal-cancelar')?.addEventListener('click', cerrarModal)
  document.getElementById('modal-overlay')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-overlay') cerrarModal()
  })
  document.getElementById('modal-confirmar')?.addEventListener('click', async (e) => {
    if (!STATE.cursoParaMatricular) return
    const restaurar = cargando(e.currentTarget, 'Matriculando...')
    const { data, error } = await matricularse(STATE.usuario.id, STATE.cursoParaMatricular.id)
    restaurar()

    if (error) { toast(error.message || 'Error al matricularse. Intenta de nuevo.', 'wa', 7000); cerrarModal(); await cargarCatalogo(); return }
    toast(data?.cambio_edicion ? `Te inscribiste en la edición ${data.edicion}. Empiezas el curso de cero.`
      : data?.edicion ? `¡Te matriculaste en la edición ${data.edicion}!` : '¡Te matriculaste correctamente!', 'ok', 5000)
    cerrarModal()
    await cargarCatalogo()
  })

  document.querySelector('.cat-body')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-accion]')
    if (!btn) return
    const { accion, id, titulo } = btn.dataset
    if (accion === 'ingresar') irAlCurso(id, titulo)
    if (accion === 'matricular') abrirModalMatricula(id, titulo)
    if (accion === 'reinscribir') abrirModalMatricula(id, titulo, true)
  })

  await cargarCatalogo()
  ocultarCarga()
}

async function cargarCatalogo() {
  const [cursos, matriculas] = await Promise.all([
    getCursos(STATE.perfil.perfil),
    getMisMatriculas(STATE.usuario.id),
  ])
  renderSesionesCatalogo(matriculas)

  const ediciones = await getEdicionesCursos(cursos.map(c => c.id))
  const edDe = (cid) => ediciones.filter(e => e.course_id === cid)
  const mapM    = Object.fromEntries(matriculas.map(m => [m.course_id, m]))

  STATE.situacionCurso = Object.fromEntries(cursos.map(c => [c.id,
    situacionMatricula(edDe(c.id).filter(e => !mapM[c.id] || e.id !== mapM[c.id].edicion_id))]))
  const cursosM = cursos.filter(c =>  mapM[c.id])
  const cursosD = cursos.filter(c => !mapM[c.id])

  const resultados = await Promise.all(cursosM.map(c => getMiResultado(c.id)))
  const mapR = Object.fromEntries(cursosM.map((c, i) => [c.id, resultados[i]]))
  const aprobado = (c) => mapR[c.id]?.estado === 'aprobado' || (!mapR[c.id] && mapM[c.id].estado === 'completado')

  document.getElementById('stat-encurso').textContent      = cursosM.filter(c => !aprobado(c)).length
  document.getElementById('stat-completados').textContent  = cursosM.filter(aprobado).length
  document.getElementById('stat-disponibles').textContent  = cursosD.length

  const datos = (c) => `data-id="${esc(c.id)}" data-titulo="${esc(c.titulo)}"`
  const tarjeta = (c, chip, cuerpoExtra, pie) => `
    <article class="cur-card">
      <div class="cur-cover">${portadaHtml(c)}${chip}</div>
      <div class="cur-body">
        <h3 class="cur-tit">${esc(c.titulo)}</h3>
        <p class="cur-desc">${esc(c.descripcion || 'Curso de formación PROMOVILIDAD')}</p>
        ${cuerpoExtra}
      </div>
      <div class="cur-pie">${pie}</div>
    </article>`

  const secM  = document.getElementById('sec-matriculados')
  const gridM = document.getElementById('grid-matriculados')
  if (cursosM.length > 0) {
    secM.style.display = 'block'
    gridM.innerHTML = cursosM.map(c => {
      const r      = mapR[c.id]
      const total  = r?.total_clases || 0
      const hechas = r?.clases_completadas || 0
      const pct    = total ? Math.round(hechas / total * 100) : 0
      const estado = r?.estado || (mapM[c.id].estado === 'completado' ? 'aprobado' : 'en_curso')

      const sinAcceso = r?.acceso === 'antes_inicio' || r?.acceso === 'cerrada'
      const [chipCls, chipTxt] = r?.acceso === 'antes_inicio' ? ['ch-gris', `Empieza el ${fmtDia(r.edicion_inicio)}`]
        : r?.acceso === 'cerrada' ? ['ch-gris', 'Edición cerrada']
        : chipEstadoCurso(estado, r?.trabajo_estado, hechas)
      const progreso = r ? `
        <div class="cur-prog">
          <div class="cur-prog-bar${estado === 'aprobado' ? ' lleno' : ''}"><span style="width:${pct}%"></span></div>
          <div class="cur-prog-txt"><span>${hechas} de ${total} clase${total === 1 ? '' : 's'}</span><strong>${pct} %</strong></div>
        </div>` : ''

      const sig = r?.acceso === 'cerrada' ? STATE.situacionCurso[c.id] : null
      const boton =
          sig?.tipo === 'abierta'  ? `<button class="btn btn-dark cur-btn" data-accion="reinscribir" ${datos(c)}><i class="fa-solid fa-rotate-right"></i> Inscribirme en la edición ${esc(sig.edicion.nombre)}</button>` +
                                     `<button class="cur-link-sec" type="button" data-accion="ingresar" ${datos(c)}>Ver mi resultado anterior</button>`
        : sinAcceso                ? `<button class="btn cur-btn" data-accion="ingresar" ${datos(c)}><i class="fa-solid fa-circle-info"></i> Ver curso</button>`
        : estado === 'aprobado'    ? `<button class="btn cur-btn" data-accion="ingresar" ${datos(c)}><i class="fa-solid fa-rotate-left"></i> Repasar</button>`
        : estado === 'desaprobado' ? `<button class="btn cur-btn" data-accion="ingresar" ${datos(c)}><i class="fa-solid fa-chart-simple"></i> Ver mi resultado</button>`
        : `<button class="btn btn-dark cur-btn" data-accion="ingresar" ${datos(c)}><i class="fa-solid fa-play"></i> ${hechas > 0 ? 'Continuar' : 'Empezar'}</button>`

      const ed = ediciones.find(x => x.id === mapM[c.id].edicion_id)
      const lineaEd = !ed ? ''
        : r?.acceso === 'antes_inicio'
          ? `<p class="cur-ed"><i class="fa-regular fa-calendar"></i> Edición ${esc(ed.nombre)} · del ${fmtDia(ed.inicio)} al ${fmtDia(ed.cierre)}</p>`
        : r?.acceso === 'cerrada' || r?.acceso === 'repaso'
          ? `<p class="cur-ed"><i class="fa-regular fa-calendar-xmark"></i> Edición ${esc(ed.nombre)} · cerró el ${fmtDia(ed.cierre)}</p>`
        : `<p class="cur-ed"><i class="fa-regular fa-calendar"></i> Edición ${esc(ed.nombre)} · cierra el ${fmtDia(ed.cierre)}</p>`
      const lineaSig = sig?.tipo === 'abierta'
          ? `<p class="cur-ed cur-ed-abierta"><i class="fa-regular fa-calendar-check"></i> Inscripciones abiertas hasta el ${fmtDia(sig.edicion.inscripcion_hasta)} · Edición ${esc(sig.edicion.nombre)}</p>`
        : sig?.tipo === 'proxima'
          ? `<p class="cur-ed"><i class="fa-regular fa-calendar"></i> Próxima edición ${esc(sig.edicion.nombre)}: inscripciones desde el ${fmtDia(sig.edicion.inscripcion_desde)}</p>`
        : ''

      const lineaArch = c.archivado ? '<p class="cur-ed"><i class="fa-solid fa-box-archive"></i> Versión anterior del curso</p>' : ''
      return tarjeta(c, `<span class="cur-chip ${chipCls}">${chipTxt}</span>`, lineaEd + lineaArch + lineaSig + progreso, boton)
    }).join('')
  } else {
    secM.style.display = 'none'
  }

  const gridD = document.getElementById('grid-disponibles')
  if (cursosD.length > 0) {

    const btnMatricular = (c) =>
      `<button class="btn btn-dark cur-btn" data-accion="matricular" ${datos(c)}><i class="fa-solid fa-plus"></i> Matricularme</button>`
    const btnCerrado = '<button class="btn cur-btn" disabled><i class="fa-solid fa-lock"></i> Inscripciones cerradas</button>'
    gridD.innerHTML = cursosD.map(c => {
      const s = STATE.situacionCurso[c.id]
      if (s.tipo === 'abierta') return tarjeta(c, '',
        `<p class="cur-ed cur-ed-abierta"><i class="fa-regular fa-calendar-check"></i> Inscripciones abiertas hasta el ${fmtDia(s.edicion.inscripcion_hasta)} · Edición ${esc(s.edicion.nombre)}</p>`,
        btnMatricular(c))
      if (s.tipo === 'proxima') return tarjeta(c, '',
        `<p class="cur-ed"><i class="fa-regular fa-calendar"></i> Próxima edición ${esc(s.edicion.nombre)}: inscripciones desde el ${fmtDia(s.edicion.inscripcion_desde)}</p>`,
        btnCerrado)
      if (s.tipo === 'cerrada') return tarjeta(c, '',
        '<p class="cur-ed"><i class="fa-regular fa-calendar-xmark"></i> Sin ediciones programadas por ahora</p>',
        btnCerrado)
      return tarjeta(c, '', '', btnMatricular(c))
    }).join('')
  } else {
    gridD.innerHTML = `<p style="font-size:13px;color:var(--muted);padding:16px 0">${
      cursos.length ? 'Ya estás matriculado en todos los cursos disponibles.' : 'Todavía no hay cursos publicados para tu perfil.'
    }</p>`
  }
}

function abrirModalMatricula(courseId, titulo, reinscribir = false) {
  STATE.cursoParaMatricular = { id: courseId, titulo }
  const s = STATE.situacionCurso?.[courseId]
  const btnOk = document.getElementById('modal-confirmar')
  if (reinscribir && s?.tipo === 'abierta') {
    document.getElementById('modal-titulo').textContent = `¿Inscribirte en la edición ${s.edicion.nombre}?`
    document.getElementById('modal-desc').textContent =
      `"${titulo}". El curso va del ${fmtDia(s.edicion.inicio)} al ${fmtDia(s.edicion.cierre)} y debes terminarlo hasta el cierre. ` +
      'Empezarás de cero: se borran tu avance, tus exámenes y tu trabajo final de la edición anterior.'
    btnOk.innerHTML = '<i class="fa-solid fa-check"></i> Inscribirme'
    document.getElementById('modal-overlay').classList.add('open')
    return
  }
  btnOk.innerHTML = '<i class="fa-solid fa-check"></i> Matricularme'
  document.getElementById('modal-titulo').textContent = '¿Matricularte en este curso?'
  const ed = s?.tipo === 'abierta'
    ? ` Te matricularás en la edición ${s.edicion.nombre}: el curso va del ${fmtDia(s.edicion.inicio)} al ${fmtDia(s.edicion.cierre)} y debes terminarlo hasta el cierre.`
    : ''
  document.getElementById('modal-desc').textContent   = `"${titulo}".${ed} Tendrás acceso a las clases y los exámenes. Al aprobar el curso obtendrás tu constancia de participación.`
  document.getElementById('modal-overlay').classList.add('open')
}

function chipEstadoCurso(estado, trabajoEstado, hechas) {
  if (estado === 'aprobado')    return ['ch-verde', 'Aprobado']
  if (estado === 'desaprobado') return ['ch-rojo',  'Desaprobado']
  if (estado === 'falta_trabajo') {
    if (trabajoEstado === 'pendiente')   return ['ch-azul',  'Trabajo en revisión']
    if (trabajoEstado === 'desaprobado') return ['ch-ambar', 'Trabajo observado']
    return ['ch-ambar', 'Falta trabajo final']
  }
  return hechas > 0 ? ['ch-azul', 'En progreso'] : ['ch-azul', 'Matriculado']
}

function portadaHtml(curso) {
  const url = portadaUrl(curso)
  return url
    ? `<img src="${esc(url)}" alt="" loading="lazy" onerror="this.remove()"/>`
    : ''
}

function irAlCurso(courseId, titulo) {
  sessionStorage.setItem('curso_id',     courseId)
  sessionStorage.setItem('curso_titulo', titulo)
  window.location.href = 'curso.html?curso=' + encodeURIComponent(courseId)
}

async function initCurso() {
  const sesion = await exigirAlumnoActivo()
  if (!sesion) return
  const { usuario, perfil } = sesion
  const $ = (id) => document.getElementById(id)
  $('det-initials').textContent = initials(perfil.full_name)
  $('det-nombre').textContent   = perfil.full_name || usuario.email
  $('det-perfil').textContent   = PERFIL_LABELS[perfil.perfil] || perfil.perfil || ''
  $('btn-salir')?.addEventListener('click', cerrarSesion)

  const courseId = new URLSearchParams(location.search).get('curso') || sessionStorage.getItem('curso_id')
  if (!courseId) { window.location.href = 'catalogo.html'; return }

  await finalizarMisQuizzesVencidos()
  const [curso, matricula, modulos] = await Promise.all([
    getCurso(courseId), getMatricula(usuario.id, courseId), getModulos(courseId),
  ])
  if (!curso || !matricula) {
    ocultarCarga()
    alert('No estás matriculado en este curso.')
    window.location.href = 'catalogo.html'; return
  }
  sessionStorage.setItem('curso_id', courseId)
  sessionStorage.setItem('curso_titulo', curso.titulo)
  STATE.cursoActual = curso
  STATE.modulos     = [...modulos].sort(ordenModulo)
  const [clasesCurso, edicionesCurso] = await Promise.all([
    getClasesDelCurso(STATE.modulos.map(m => m.id), courseId),
    matricula.edicion_id ? getEdicionesCursos([courseId]) : Promise.resolve([]),
  ])
  STATE.clasesCurso = clasesCurso
  STATE.edicionDetalle = edicionesCurso.find(e => e.id === matricula.edicion_id) || null
  STATE.edicionesCurso = edicionesCurso
  STATE.cronograma  = await getCronograma({ edicionIds: [STATE.edicionDetalle?.id], courseIds: [courseId] })
  STATE.refrescar   = refrescarDetalle

  initAccionesCurso()
  initConsultaGeneral(courseId)
  await refrescarDetalle()
  ocultarCarga()
}

const ICONO_CRONO = { reunion: 'fa-solid fa-video', modulo: 'fa-solid fa-layer-group', limite: 'fa-solid fa-flag-checkered' }

function yaTermino(x) {
  const hoy = hoyLima()
  if (x.fecha !== hoy) return x.fecha < hoy
  if (!x.hora) return false
  const ahora = new Date().toLocaleTimeString('en-GB', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit' })
  const fin = x.hora_fin ? hhmm(x.hora_fin)
            : String(Math.min(23, +hhmm(x.hora).slice(0, 2) + 3)).padStart(2, '0') + hhmm(x.hora).slice(2)
  return fin <= ahora
}

function renderCronogramaAlumno(ocultar) {
  const $ = (id) => document.getElementById(id)
  const card = $('card-crono'), banner = $('det-sesion')
  if (!card || !banner) return
  const items = ocultar ? [] : (STATE.cronograma || [])
  card.hidden = !items.length
  banner.hidden = true
  if (!items.length) return

  const hoy = hoyLima()
  const terminada = yaTermino
  const horas = horasTexto

  const prox = items.find(x => x.tipo === 'reunion' && !terminada(x))
  if (prox) {
    const meet = enlaceOk(prox.enlace_meet)
    const cuando = prox.fecha === hoy ? 'Hoy' : diaTexto(prox.fecha)
    banner.hidden = false
    banner.innerHTML = `
      <i class="fa-solid fa-video det-sesion-ic" aria-hidden="true"></i>
      <div class="det-sesion-txt">
        <span>${prox.fecha === hoy ? 'Sesión en vivo de hoy' : 'Próxima sesión en vivo'}</span>
        <strong>${esc(prox.titulo)}</strong>
        <em>${esc(cuando)}${prox.hora ? ` · ${esc(horas(prox))} (hora de Lima)` : ''}</em>
      </div>
      ${meet ? `<a class="btn btn-sm btn-grad" href="${esc(meet)}" target="_blank" rel="noopener"><i class="fa-solid fa-video"></i> Entrar a la sesión</a>`
             : '<span class="det-sesion-pend">El enlace se publicará aquí antes de la sesión.</span>'}`
  }

  const fila = (x) => {
    const pasada = terminada(x)
    const meet = enlaceOk(x.enlace_meet), grab = enlaceOk(x.enlace_grabacion)
    const accion = x.tipo !== 'reunion' ? ''
      : grab ? `<a href="${esc(grab)}" target="_blank" rel="noopener"><i class="fa-solid fa-circle-play"></i> Ver grabación</a>`
      : !pasada && meet ? `<a href="${esc(meet)}" target="_blank" rel="noopener"><i class="fa-solid fa-video"></i> Enlace de Meet</a>`
      : ''
    const google = !pasada && x.tipo === 'reunion'
      ? `<a href="${esc(enlaceGoogle({ ...x, curso: STATE.cursoActual?.titulo, edicion: STATE.edicionDetalle?.nombre }))}" target="_blank" rel="noopener" title="Agregar a mi Google Calendar"><i class="fa-regular fa-calendar-plus"></i> Google Calendar</a>` : ''
    return `
      <li class="cr-al${x.fecha === hoy ? ' cr-al-hoy' : ''}">
        <i class="${ICONO_CRONO[x.tipo] || 'fa-regular fa-calendar'} cr-al-ic" aria-hidden="true"></i>
        <div>
          <span class="cr-al-fecha">${x.fecha === hoy ? 'Hoy' : esc(diaTexto(x.fecha))}${x.hora ? ' · ' + esc(horas(x)) : ''}</span>
          <strong>${esc(x.titulo)}</strong>
          ${x.descripcion ? `<p>${esc(x.descripcion)}</p>` : ''}
          ${accion || google ? `<div class="cr-al-acc">${accion}${google}</div>` : ''}
        </div>
      </li>`
  }
  const futuras = items.filter(x => !terminada(x)), pasadas = items.filter(terminada)
  $('crono-tit').textContent = `Cronograma · Edición ${STATE.edicionDetalle?.nombre || ''}`
  $('crono-lista').innerHTML = `
    ${futuras.length ? `<ul class="cr-al-lista">${futuras.map(fila).join('')}</ul>` : '<p class="cr-al-vacio">No hay más actividades programadas.</p>'}
    ${pasadas.length ? `<details class="cr-al-pasadas"><summary>Actividades pasadas (${pasadas.length})</summary>
      <ul class="cr-al-lista">${pasadas.map(fila).join('')}</ul></details>` : ''}
    <p class="cr-al-nota">Horas de Lima · <a href="calendario.html">Ver mi calendario</a></p>`
}

async function pintarConsultasGenerales(courseId) {
  const caja = document.getElementById('cg-lista')
  if (!caja) return
  const lista = await getConsultasGenerales(STATE.usuario.id, courseId)

  const pendiente = lista.some(c => !c.respondida)
  const form = document.getElementById('cg-form')
  const espera = document.getElementById('cg-espera')
  if (form) form.hidden = pendiente
  if (espera) espera.hidden = !pendiente
  caja.innerHTML = lista.length ? `
    <div class="cg-tit">Tus consultas</div>
    <ul class="cg-lista">${lista.map(c => `
      <li class="cg-it">
        <span class="cg-fecha">${esc(formatFecha(c.created_at))} · ${c.respondida ? '<span class="cg-ok">Respondida</span>' : '<span class="cg-pend">Esperando respuesta</span>'}</span>
        <p class="cg-preg">${esc(c.pregunta)}</p>
        ${c.respondida ? `<p class="cg-resp"><strong>El profesor:</strong> ${esc(c.respuesta)}</p>` : ''}
      </li>`).join('')}</ul>` : ''
}

function initConsultaGeneral(courseId) {
  const btn = document.getElementById('cg-enviar')
  if (!btn) return
  btn.addEventListener('click', async () => {
    const ta = document.getElementById('cg-texto')
    const txt = ta.value.trim()
    if (txt.length < 5) { toast('Escribe tu consulta primero', 'wa'); ta.focus(); return }
    const restaurar = cargando(btn, 'Enviando...')
    const { error } = await enviarConsultaGeneral(STATE.usuario.id, courseId, txt)
    restaurar()
    if (error) {
      if (error.code === '23505') {
        toast('Ya tienes una consulta esperando respuesta. Cuando el profesor te responda podrás enviar otra.', 'wa', 6000)
        await pintarConsultasGenerales(courseId)
      } else toast('No se pudo enviar la consulta. ' + (error.message || ''), 'wa', 6000)
      return
    }
    ta.value = ''
    toast('Consulta enviada. El profesor te responderá aquí y te avisaremos en la campanita.', 'ok', 5000)
    await pintarConsultasGenerales(courseId)
  })
  pintarConsultasGenerales(courseId)
}

const inicioDiaLima = (d) => d + 'T05:00:00Z'
const recorte = (t, n) => { const x = String(t || '').replace(/\s+/g, ' ').trim(); return x.length > n ? x.slice(0, n - 1) + '…' : x }

async function calcularAvisos() {
  const uid = STATE.usuario.id
  const hoy = hoyLima(), manana = sumarDias(hoy, 1)
  const enc = encodeURIComponent
  const matriculas = await getMisMatriculas(uid)
  const cursos = new Map(matriculas.map(m => [m.course_id, m.courses?.titulo || 'tu curso']))
  const [ediciones, respondidas, crono] = await Promise.all([
    getEdicionesCursos([...cursos.keys()]),
    getConsultasRespondidas(uid, new Date(Date.now() - 30 * 864e5).toISOString()),
    getCronograma({ edicionIds: matriculas.map(m => m.edicion_id), courseIds: [...cursos.keys()], generales: true, desde: hoy, hasta: sumarDias(hoy, 90) }),
  ])
  const avisos = []

  for (const c of respondidas) {
    const cid = c.course_id || c.classes?.modules?.course_id
    avisos.push({
      id: 'r' + c.id, icono: 'fa-solid fa-reply', texto: 'El profesor respondió tu consulta',
      sub: `«${recorte(c.pregunta, 70)}» · ${c.classes?.titulo || cursos.get(cid) || ''}`,
      fecha: c.respondida_at,
      link: c.class_id ? `aula.html?curso=${enc(cid)}&clase=${enc(c.class_id)}` : `curso.html?curso=${enc(cid)}#card-consulta`,
    })
  }

  for (const m of matriculas) {
    const ed = ediciones.find(e => e.id === m.edicion_id)
    if (!ed) continue
    const t = cursos.get(m.course_id), link = `curso.html?curso=${enc(m.course_id)}`
    if (ed.inicio === hoy)    avisos.push({ id: 'i' + ed.id, icono: 'fa-solid fa-play', texto: 'Hoy empieza tu curso', sub: t, fecha: inicioDiaLima(hoy), link })
    if (ed.inicio === manana) avisos.push({ id: 'i' + ed.id, icono: 'fa-solid fa-play', texto: 'Mañana empieza tu curso', sub: t, fecha: inicioDiaLima(hoy), link })
    if (!m.fecha_completado && ed.inicio <= hoy && hoy <= ed.cierre) {
      const dias = Math.round((Date.parse(ed.cierre) - Date.parse(hoy)) / 864e5)
      if ([7, 3, 2, 1, 0].includes(dias)) avisos.push({
        id: 'c' + ed.id, icono: 'fa-solid fa-hourglass-half',
        texto: dias ? `Faltan ${dias} día${dias === 1 ? '' : 's'} para el cierre de tu curso` : 'Hoy es el último día de tu curso',
        sub: `${t} · cierra el ${fmtDia(ed.cierre)}`, fecha: inicioDiaLima(hoy), link,
      })
    }
  }

  const deQuien = (x) => x.edicion_id ? cursos.get(matriculas.find(m => m.edicion_id === x.edicion_id)?.course_id) || ''
                       : x.course_id ? cursos.get(x.course_id) || '' : 'Aviso general'
  const recientes = Date.now() - 14 * 864e5
  for (const x of crono) {
    if (yaTermino(x)) continue
    const creado = x.created_at ? Date.parse(x.created_at) : 0
    if (x.tipo === 'reunion' && (x.fecha === hoy || x.fecha === manana)) {
      avisos.push({
        id: 's' + x.id, icono: 'fa-solid fa-video',
        texto: `${x.fecha === hoy ? 'Hoy' : 'Mañana'}${x.hora ? ' a las ' + hhmm(x.hora) : ''}: ${x.titulo}`,
        sub: deQuien(x),
        fecha: new Date(Math.max(Date.parse(inicioDiaLima(hoy)), creado)).toISOString(), link: 'calendario.html',
      })
    } else if (creado > recientes) {
      avisos.push({
        id: 'n' + x.id, icono: 'fa-regular fa-calendar-plus', texto: `Nuevo en tu calendario: ${x.titulo}`,
        sub: `${diaTexto(x.fecha)}${x.hora ? ' · ' + hhmm(x.hora) : ''} · ${deQuien(x)}`,
        fecha: x.created_at, link: 'calendario.html',
      })
    }
  }
  return avisos.sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha)).slice(0, 20)
}

function cuandoAviso(iso) {
  const d = new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
  const hoy = hoyLima()
  if (d === hoy) return 'Hoy'
  if (d === sumarDias(hoy, -1)) return 'Ayer'
  return fmtDia(d)
}

async function initCampanita() {
  const caja = document.querySelector('[data-campana]')
  if (!caja || caja.dataset.listo || !STATE.usuario) return
  caja.dataset.listo = '1'
  const btn = caja.querySelector('.campana-btn'), panel = caja.querySelector('.campana-panel'), num = caja.querySelector('.campana-n')
  let avisos = []
  try { avisos = await calcularAvisos() } catch (e) { console.error('Campanita:', e) }
  const visto = Date.parse(STATE.perfil?.avisos_vistos_at || '') || 0
  const esNuevo = (a) => Date.parse(a.fecha) > visto
  let pendientes = avisos.filter(esNuevo).length
  const pintarNumero = () => {
    num.hidden = !pendientes
    num.textContent = pendientes > 9 ? '9+' : pendientes
    btn.setAttribute('aria-label', pendientes ? `Avisos: ${pendientes} nuevo${pendientes === 1 ? '' : 's'}` : 'Avisos')
  }
  pintarNumero()
  panel.innerHTML = `
    <div class="campana-cab"><strong>Avisos</strong><a href="calendario.html"><i class="fa-regular fa-calendar-days"></i> Mi calendario</a></div>
    ${avisos.length ? `<ul class="campana-lista">${avisos.map(a => `
      <li class="campana-it${esNuevo(a) ? ' campana-nuevo' : ''}">
        <a href="${esc(a.link)}">
          <i class="${a.icono}" aria-hidden="true"></i>
          <div><strong>${esc(a.texto)}</strong>${a.sub ? `<span>${esc(a.sub)}</span>` : ''}<em>${esc(cuandoAviso(a.fecha))}</em></div>
        </a>
      </li>`).join('')}</ul>`
      : '<p class="campana-vacio"><i class="fa-regular fa-bell-slash"></i> No tienes avisos por ahora.</p>'}`

  const cerrar = () => { panel.hidden = true; btn.setAttribute('aria-expanded', 'false') }
  btn.addEventListener('click', async (e) => {
    e.stopPropagation()
    const abrir = panel.hidden
    panel.hidden = !abrir
    btn.setAttribute('aria-expanded', String(abrir))
    if (abrir && pendientes) {
      pendientes = 0
      pintarNumero()
      if (await marcarAvisosVistos()) STATE.perfil.avisos_vistos_at = new Date().toISOString()
    }
  })
  document.addEventListener('click', (e) => { if (!panel.hidden && !caja.contains(e.target)) cerrar() })
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) { cerrar(); btn.focus() } })
}

const CALA = { anio: 0, mes: 0, sel: '', evs: [] }

async function initCalendarioAlumno() {
  const sesion = await exigirAlumnoActivo()
  if (!sesion) return
  const { usuario, perfil } = sesion
  const $ = (id) => document.getElementById(id)
  $('cat-initials').textContent = initials(perfil.full_name)
  $('cat-nombre').textContent   = perfil.full_name || usuario.email
  $('cat-perfil').textContent   = PERFIL_LABELS[perfil.perfil] || perfil.perfil || ''
  $('btn-salir')?.addEventListener('click', cerrarSesion)

  const matriculas = await getMisMatriculas(usuario.id)
  const [ediciones, items] = await Promise.all([
    getEdicionesCursos([...new Set(matriculas.map(m => m.course_id))]),
    getCronograma({ edicionIds: matriculas.map(m => m.edicion_id), courseIds: matriculas.map(m => m.course_id), generales: true }),
  ])

  const cursos = [...new Map(matriculas.map(m => [m.course_id, m.courses])).entries()]
    .sort((a, b) => (a[1]?.orden ?? 0) - (b[1]?.orden ?? 0))
  const color = new Map(cursos.map(([id], i) => [id, i % 6]))
  const titulo = new Map(cursos.map(([id, c]) => [id, c?.titulo || 'Curso']))
  const evs = []
  for (const m of matriculas) {
    const base = { curso: titulo.get(m.course_id), courseId: m.course_id, color: color.get(m.course_id) ?? 0 }

    for (const x of items.filter(z => !z.edicion_id && z.course_id === m.course_id)) evs.push({ ...x, ...base, edicion: '' })
    const ed = ediciones.find(e => e.id === m.edicion_id)
    if (!ed) continue
    for (const x of items.filter(z => z.edicion_id === ed.id)) evs.push({ ...x, ...base, edicion: ed.nombre })
    evs.push({ ...base, edicion: ed.nombre, id: 'i:' + ed.id, auto: true, fecha: ed.inicio, titulo: 'Empieza tu curso', tipo: 'inicio' })
    evs.push({ ...base, edicion: ed.nombre, id: 'c:' + ed.id, auto: true, fecha: ed.cierre, titulo: 'Último día del curso', tipo: 'cierre' })
  }

  for (const x of items.filter(z => !z.edicion_id && !z.course_id)) evs.push({ ...x, curso: 'Aviso general', general: true, color: 'g' })
  CALA.evs = evs
  const hoy = hoyLima()
  CALA.anio = +hoy.slice(0, 4); CALA.mes = +hoy.slice(5, 7) - 1; CALA.sel = hoy

  const caja = $('cal-alumno')
  caja.addEventListener('click', (e) => {
    const nav = e.target.closest('[data-cal-nav]')
    if (nav) {
      const v = nav.dataset.calNav
      if (v === 'hoy') { const h = hoyLima(); CALA.anio = +h.slice(0, 4); CALA.mes = +h.slice(5, 7) - 1; CALA.sel = h }
      else { const d = new Date(Date.UTC(CALA.anio, CALA.mes + (+v), 1)); CALA.anio = d.getUTCFullYear(); CALA.mes = d.getUTCMonth() }
      return renderCalAlumno()
    }
    const ev = e.target.closest('[data-cal-ev]')
    const dia = e.target.closest('[data-cal-dia]')
    if (ev || dia) {
      CALA.sel = ev ? (CALA.evs.find(z => z.id === ev.dataset.calEv)?.fecha || CALA.sel) : dia.dataset.calDia
      renderCalAlumno()

      if (window.matchMedia('(max-width: 760px)').matches) document.getElementById('cal-al-dia')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  })
  renderCalAlumno()
  ocultarCarga()
}

function htmlActividadAlumno(e) {
  const hoy = hoyLima()
  const pasada = yaTermino(e)
  const meet = enlaceOk(e.enlace_meet), grab = enlaceOk(e.enlace_grabacion)
  const icono = e.auto ? (e.tipo === 'inicio' ? 'fa-solid fa-play' : 'fa-solid fa-flag-checkered') : (ICONO_CRONO[e.tipo] || 'fa-regular fa-calendar')
  const acciones = [
    e.tipo === 'reunion' && !pasada && meet ? `<a class="btn btn-sm btn-grad" href="${esc(meet)}" target="_blank" rel="noopener"><i class="fa-solid fa-video"></i> Entrar a la sesión</a>` : '',
    e.tipo === 'reunion' && !pasada && !meet ? '<span class="cal-al-pend">El enlace se publicará antes de la sesión.</span>' : '',
    grab ? `<a class="cal-al-link" href="${esc(grab)}" target="_blank" rel="noopener"><i class="fa-solid fa-circle-play"></i> Ver grabación</a>` : '',
    !e.auto && !pasada ? `<a class="cal-al-link" href="${esc(enlaceGoogle(e))}" target="_blank" rel="noopener"><i class="fa-regular fa-calendar-plus"></i> Agregar a Google Calendar</a>` : '',
    e.courseId ? `<a class="cal-al-link" href="curso.html?curso=${encodeURIComponent(e.courseId)}"><i class="fa-solid fa-book-open"></i> Ir al curso</a>` : '',
  ].filter(Boolean).join('')
  return `
    <li class="cal-al-it${pasada ? ' cal-al-pasada' : ''}">
      <i class="cal-punto cal-c${e.color}${e.auto ? ' cal-auto' : ''}"></i>
      <div>
        <span class="cal-al-cuando"><i class="${icono}"></i> ${e.fecha === hoy ? 'Hoy' : esc(diaTexto(e.fecha))}${e.hora ? ' · ' + esc(horasTexto(e)) : ''}</span>
        <strong>${esc(e.titulo)}</strong>
        <span class="cal-al-curso">${e.general ? 'Aviso general para todos los alumnos' : esc(e.curso) + (e.edicion ? ' · Edición ' + esc(e.edicion) : '')}</span>
        ${e.descripcion ? `<p>${esc(e.descripcion)}</p>` : ''}
        <div class="cal-al-acc">${acciones}</div>
      </div>
    </li>`
}

function renderCalAlumno() {
  const caja = document.getElementById('cal-alumno')
  const hoy = hoyLima()
  if (!CALA.evs.length) {
    caja.innerHTML = `<div class="empty-state"><i class="fa-regular fa-calendar-days"></i>Cuando te matricules en un curso, aquí verás sus sesiones en vivo, fechas límite y el inicio y cierre de cada curso.</div>`
    return
  }
  const delDia = CALA.evs.filter(e => e.fecha === CALA.sel).sort(ordenEventos)

  const proximas = CALA.sel !== hoy ? []
    : CALA.evs.filter(e => e.fecha > hoy && e.fecha <= sumarDias(hoy, 30)).sort(ordenEventos).slice(0, 6)
  const leyenda = [...new Map(CALA.evs.map(e => [e.general ? 'g' : e.courseId, e])).values()]
  caja.innerHTML = `
    <div class="cal-leyenda">
      ${leyenda.map(e => `<span><i class="cal-punto cal-c${e.color}"></i>${esc(e.curso)}</span>`).join('')}
      ${CALA.evs.some(e => e.auto) ? '<span><i class="cal-punto cal-auto"></i>Inicio y cierre de tu curso</span>' : ''}
    </div>
    <div class="cal-layout">
      <div class="cal-caja">${htmlMes({ anio: CALA.anio, mes: CALA.mes, eventos: CALA.evs, hoy, seleccionado: CALA.sel })}</div>
      <div class="cal-dia" id="cal-al-dia">
        <div class="cal-dia-cab"><h4>${CALA.sel === hoy ? 'Hoy, ' + esc(diaTexto(CALA.sel).replace(/^./, c => c.toLowerCase())) : esc(diaTexto(CALA.sel))}</h4></div>
        ${delDia.length ? `<ul class="cal-al-lista">${delDia.map(htmlActividadAlumno).join('')}</ul>` : '<p class="cal-dia-vacio">No hay actividades este día.</p>'}
        ${proximas.length ? `<h4 class="cal-prox-tit">Próximos días</h4><ul class="cal-al-lista">${proximas.map(htmlActividadAlumno).join('')}</ul>` : ''}
      </div>
    </div>`
}

async function renderSesionesCatalogo(matriculas) {
  const caja = document.getElementById('cat-sesiones')
  if (!caja) return
  const hoy = hoyLima(), manana = sumarDias(hoy, 1)
  const items = (await getCronograma({
    edicionIds: matriculas.map(m => m.edicion_id), courseIds: matriculas.map(m => m.course_id), generales: true,
    desde: hoy, hasta: manana, tipo: 'reunion',
  })).filter(x => !yaTermino(x))
  if (!items.length) { caja.hidden = true; return }
  const curso = (x) => x.edicion_id ? (matriculas.find(m => m.edicion_id === x.edicion_id)?.courses?.titulo || '')
                    : x.course_id ? (matriculas.find(m => m.course_id === x.course_id)?.courses?.titulo || '')
                    : 'Aviso general para todos los alumnos'
  caja.hidden = false
  caja.innerHTML = items.slice(0, 3).map(x => {
    const meet = enlaceOk(x.enlace_meet)
    return `
    <div class="det-sesion cat-sesion">
      <i class="fa-solid fa-video det-sesion-ic" aria-hidden="true"></i>
      <div class="det-sesion-txt">
        <span>${x.fecha === hoy ? 'Hoy' : 'Mañana'}${x.hora ? ' · ' + esc(horasTexto(x)) : ''} · Sesión en vivo</span>
        <strong>${esc(x.titulo)}</strong>
        <em>${esc(curso(x))}</em>
      </div>
      ${meet ? `<a class="btn btn-sm btn-grad" href="${esc(meet)}" target="_blank" rel="noopener"><i class="fa-solid fa-video"></i> Entrar a la sesión</a>`
             : '<a class="btn btn-sm btn-ghost" href="calendario.html"><i class="fa-regular fa-calendar-days"></i> Ver calendario</a>'}
    </div>`
  }).join('')
}

async function refrescarDetalle() {
  const cid = STATE.cursoActual.id
  const [estados, resultado, trabajo, certificado] = await Promise.all([
    getMisClases(cid), getMiResultado(cid), getExamen(STATE.usuario.id, cid),
    getCertificado(STATE.usuario.id, cid),
  ])
  STATE.estados   = new Map(estados.map(e => [e.class_id, e]))
  STATE.resultado = resultado
  STATE.trabajo   = trabajo
  STATE.certificado = certificado

  const pos = (c) => STATE.estados.get(c.id)?.posicion ?? 1e9
  STATE.todasClases = [...STATE.clasesCurso].sort((a, b) => pos(a) - pos(b))
  renderDetalle()
  renderResultado()
  renderTrabajo()
}

const minutosDe = (seg) => Math.max(1, Math.round((seg || 0) / 60))
function duracionTexto(seg) {
  const min = Math.round((seg || 0) / 60)
  if (!min) return ''
  const h = Math.floor(min / 60), m = min % 60
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`
}

function renderDetalle() {
  const $ = (id) => document.getElementById(id)
  const curso  = STATE.cursoActual
  const r      = STATE.resultado
  const clases = STATE.todasClases
  const cid    = encodeURIComponent(curso.id)
  const enlaceClase = (c) => `aula.html?curso=${cid}&clase=${encodeURIComponent(c.id)}`

  document.title = `${curso.titulo} · PROMOVILIDAD`
  $('det-titulo').textContent = curso.titulo
  $('det-desc').textContent   = curso.descripcion || 'Curso de formación PROMOVILIDAD'
  const ed = STATE.edicionDetalle

  const acceso = r?.acceso
  const sinAcceso = acceso === 'antes_inicio' || acceso === 'cerrada'
  if ($('det-edicion')) {
    $('det-edicion').hidden = !ed
    $('det-edicion').classList.toggle('det-edicion-aviso', sinAcceso)
    if (ed) $('det-edicion').innerHTML =
        acceso === 'antes_inicio'
        ? `<i class="fa-regular fa-calendar"></i> Tu curso empieza el ${fmtDia(ed.inicio)} (edición ${esc(ed.nombre)}). Ese día se abren las clases; debes terminarlo hasta el ${fmtDia(ed.cierre)}.`
      : acceso === 'cerrada'
        ? `<i class="fa-regular fa-calendar-xmark"></i> La edición ${esc(ed.nombre)} cerró el ${fmtDia(ed.cierre)} y no culminaste el curso. ${esc(textoSiguienteEdicion())}`
      : acceso === 'repaso'
        ? `<i class="fa-regular fa-calendar-check"></i> Edición ${esc(ed.nombre)} · cerró el ${fmtDia(ed.cierre)}. Culminaste el curso: puedes repasarlo.`
        : `<i class="fa-regular fa-calendar"></i> Edición ${esc(ed.nombre)} · del ${fmtDia(ed.inicio)} al ${fmtDia(ed.cierre)} (debes terminar hasta el cierre)`
  }
  $('det-regla-trabajo').hidden = !curso.requiere_trabajo
  renderCronogramaAlumno(acceso === 'cerrada')

  if ($('card-consulta')) {
    const antes = $('card-consulta').hidden
    $('card-consulta').hidden = sinAcceso
    if (antes && !sinAcceso && location.hash === '#card-consulta') setTimeout(() => $('card-consulta').scrollIntoView({ behavior: 'smooth' }), 300)
  }

  const portada = $('det-portada')
  const url = portadaUrl(curso)
  portada.querySelector('img')?.remove()
  if (url) {
    const img = document.createElement('img')
    img.src = url; img.alt = ''
    img.onerror = () => img.remove()
    portada.prepend(img)
  }

  const total  = r?.total_clases ?? clases.length
  const hechas = r?.clases_completadas ?? clases.filter(c => est(c)?.hecha).length
  const pct    = total ? Math.round(hechas / total * 100) : 0
  $('det-anillo').style.setProperty('--p', pct)
  $('det-anillo').classList.toggle('lleno', r?.estado === 'aprobado')
  $('det-pct').textContent = `${pct} %`
  $('det-prog-clases').textContent  = `${hechas} de ${total} clase${total === 1 ? '' : 's'}`
  $('det-prog-quizzes').textContent = r?.total_quizzes ? `${r.quizzes_rendidos} de ${r.total_quizzes} exámenes` : ''

  const [chipCls, chipTxt] = acceso === 'antes_inicio' ? ['ch-gris', `Empieza el ${fmtDia(r.edicion_inicio)}`]
    : acceso === 'cerrada' ? ['ch-gris', 'Edición cerrada']
    : chipEstadoCurso(r?.estado || 'en_curso', r?.trabajo_estado, hechas)
  $('det-chip').className   = `cur-chip det-chip ${chipCls}`
  $('det-chip').textContent = chipTxt

  const segTotal = clases.reduce((s, c) => s + (c.duracion_seg || 0), 0)
  const nQuizzes = clases.filter(c => est(c)?.tiene_quiz).length
  const meta = [
    `<li><i class="fa-solid fa-layer-group"></i> ${STATE.modulos.length} módulo${STATE.modulos.length === 1 ? '' : 's'}</li>`,
    `<li><i class="fa-regular fa-circle-play"></i> ${clases.length} clase${clases.length === 1 ? '' : 's'}</li>`,
    segTotal ? `<li><i class="fa-regular fa-clock"></i> ${duracionTexto(segTotal)} de video</li>` : '',
    nQuizzes ? `<li><i class="fa-regular fa-circle-question"></i> ${nQuizzes} ${nQuizzes === 1 ? 'examen' : 'exámenes'}</li>` : '',
  ]
  $('det-meta').innerHTML = meta.join('')

  const abiertas  = clases.filter(c => est(c)?.desbloqueada)
  const siguiente = abiertas.find(c => !est(c).hecha)
  const btn = $('det-continuar')
  const txt = btn.querySelector('span')
  btn.classList.remove('deshabilitado')
  if (!clases.length) {
    txt.textContent = 'Pronto habrá clases'
    btn.removeAttribute('href'); btn.classList.add('deshabilitado')
    $('det-siguiente').textContent = ''
  } else if (sinAcceso) {
    txt.textContent = acceso === 'antes_inicio' ? `Empieza el ${fmtDia(r.edicion_inicio)}` : 'Edición cerrada'
    btn.removeAttribute('href'); btn.classList.add('deshabilitado')
    $('det-siguiente').textContent = ''
  } else if (siguiente && r?.estado !== 'aprobado') {
    txt.textContent = hechas > 0 ? 'Continuar donde lo dejé' : 'Empezar el curso'
    btn.href = enlaceClase(siguiente)
    $('det-siguiente').textContent = `Sigue: ${siguiente.titulo}`
  } else {
    txt.textContent = 'Repasar el curso'
    btn.href = `aula.html?curso=${cid}`
    $('det-siguiente').textContent = ''
  }

  const cont = $('det-modulos')
  if (!STATE.modulos.length) {
    cont.innerHTML = '<div class="det-vacio">Este curso todavía no tiene módulos publicados.</div>'
    return
  }
  cont.innerHTML = STATE.modulos.map((m, i) => {
    const cm      = clases.filter(c => c.module_id === m.id)
    const hechasM = cm.filter(c => est(c)?.hecha).length
    const lock    = cm.length > 0 && cm.every(c => !est(c)?.desbloqueada)
    const done    = cm.length > 0 && hechasM === cm.length
    const actual  = !!siguiente && siguiente.module_id === m.id
    const pctM    = cm.length ? Math.round(hechasM / cm.length * 100) : 0
    const segM    = cm.reduce((s, c) => s + (c.duracion_seg || 0), 0)
    const quizM   = cm.filter(c => est(c)?.tiene_quiz).length
    const [eCls, eTxt] = done ? ['ch-verde', 'Completado']
                       : lock ? ['ch-gris', 'Bloqueado']
                       : (hechasM > 0 || actual) ? ['ch-azul', 'En progreso']
                       : ['ch-gris', 'Pendiente']
    const num = done ? '<i class="fa-solid fa-check"></i>'
              : lock ? '<i class="fa-solid fa-lock"></i>'
              : String(i + 1).padStart(2, '0')
    const metaM = [`${cm.length} clase${cm.length === 1 ? '' : 's'}`]
    if (segM)  metaM.push(duracionTexto(segM))
    if (quizM) metaM.push(`${quizM} ${quizM === 1 ? 'examen' : 'exámenes'}`)

    const items = cm.map((c, k) => {
      const e = est(c)
      const bloqueada = !e?.desbloqueada
      const esSig = siguiente?.id === c.id
      const estado = bloqueada ? ' bloqueada' : e?.hecha ? ' hecha' : ''
      const icono = bloqueada ? '<i class="fa-solid fa-lock"></i>'
                  : e?.hecha ? '<i class="fa-solid fa-check"></i>'
                  : esSig ? '<i class="fa-solid fa-play"></i>' : ''
      const metaC = [`Clase ${k + 1}`]
      if (c.duracion_seg) metaC.push(`<i class="fa-regular fa-clock"></i> ${minutosDe(c.duracion_seg)} min`)
      if (e?.tiene_quiz) metaC.push(e.quiz_rendido && e.mejor_nota != null
        ? `<i class="fa-regular fa-circle-check"></i> Examen ${esc(e.mejor_nota)}/20`
        : '<i class="fa-regular fa-circle-question"></i> Examen')
      const inner = `
        <span class="tl-punto">${icono}</span>
        <span class="tl-txt">
          <span class="tl-tit">${esc(c.titulo)}</span>
          <span class="tl-meta">${metaC.join('<span class="tl-sep">·</span>')}${e?.actualizada ? '<span class="tl-chip">Actualizada</span>' : ''}</span>
        </span>`
      return bloqueada
        ? `<li><span class="tl-clase bloqueada" title="${
            acceso === 'antes_inicio' ? `Se abre el ${fmtDia(r.edicion_inicio)}, cuando empieza tu edición`
            : acceso === 'cerrada' ? 'La edición ya cerró'
            : 'Se abre al completar la clase anterior (video y examen)'}">${inner}</span></li>`
        : `<li><a class="tl-clase${estado}${esSig ? ' actual' : ''}" href="${enlaceClase(c)}">${inner}</a></li>`
    }).join('')

    return `
      <details class="det-mod${done ? ' hecho' : ''}${lock ? ' bloqueado' : ''}${actual ? ' actual' : ''}" ${actual ? 'open' : ''}>
        <summary>
          <span class="det-mod-num">${num}</span>
          <span class="det-mod-txt">
            <span class="det-mod-tit">${esc(m.titulo)}</span>
            <span class="det-mod-meta">${metaM.join(' · ')}</span>
          </span>
          <span class="det-mod-estado">
            <span class="cur-chip ${eCls}">${eTxt}</span>
            <span class="det-mod-bar${done ? ' lleno' : ''}"><span style="width:${pctM}%"></span></span>
          </span>
          <i class="fa-solid fa-chevron-down det-chev"></i>
        </summary>
        ${m.descripcion ? `<p class="det-mod-desc">${esc(m.descripcion)}</p>` : ''}
        ${cm.length ? `<ol class="tl-lista det-clases">${items}</ol>` : '<div class="det-vacio">Este módulo todavía no tiene clases.</div>'}
      </details>`
  }).join('')
}

const est = (clase) => (clase ? STATE.estados.get(clase.id) : null)

const intentosDe = (clase) => {
  const x = clase && STATE.intentosQuiz?.get(clase.id)
  return { usados: x?.intentos_usados || 0, puedeOtro: !!x?.puede_otro_intento }
}
const ordenModulo = (a, b) => (a.orden ?? 0) - (b.orden ?? 0) || String(a.id).localeCompare(String(b.id))

async function initAula() {
  mostrarCarga('Cargando tu curso...')
  const sesion = await exigirAlumnoActivo()
  if (!sesion) return false
  const { usuario, perfil } = sesion

  document.getElementById('sb-nombre').textContent   = perfil.full_name || usuario.email
  document.getElementById('sb-perfil').textContent   = PERFIL_LABELS[perfil.perfil] || perfil.perfil || ''
  document.getElementById('sb-initials').textContent = initials(perfil.full_name)
  document.getElementById('btn-salir')?.addEventListener('click', async () => { await detenerSeguimiento(); await cerrarSesion() })

  document.getElementById('btn-volver')?.addEventListener('click', async (ev) => {
    ev.preventDefault()
    try { await detenerSeguimiento() } catch {   }
    const cid = STATE.cursoActual?.id || new URLSearchParams(location.search).get('curso')
    window.location.href = cid ? 'curso.html?curso=' + encodeURIComponent(cid) : 'catalogo.html'
  })

  const courseId = new URLSearchParams(location.search).get('curso') || sessionStorage.getItem('curso_id')
  if (!courseId) { window.location.href = 'catalogo.html'; return false }

  await finalizarMisQuizzesVencidos()

  const [curso, matricula, modulos, estados, progreso, resultado, trabajo, intentos] = await Promise.all([
    getCurso(courseId), getMatricula(usuario.id, courseId), getModulos(courseId),
    getMisClases(courseId), getProgreso(usuario.id, courseId), getMiResultado(courseId),
    getExamen(usuario.id, courseId), getMisIntentosQuiz(courseId),
  ])
  STATE.intentosQuiz = new Map(intentos.map(x => [x.class_id, x]))
  if (!curso || !matricula) {
    ocultarCarga()
    alert('No estás matriculado en este curso.')
    window.location.href = 'catalogo.html'; return false
  }

  if (resultado?.acceso === 'antes_inicio' || resultado?.acceso === 'cerrada') {
    window.location.replace('curso.html?curso=' + encodeURIComponent(courseId)); return false
  }
  sessionStorage.setItem('curso_id', courseId)
  sessionStorage.setItem('curso_titulo', curso.titulo)
  STATE.cursoActual = curso
  STATE.refrescar   = refrescarEstado
  document.getElementById('sb-curso').textContent = curso.titulo
  const verRes = document.getElementById('sb-ver-res')
  if (verRes) verRes.href = 'curso.html?curso=' + encodeURIComponent(courseId)
  document.title = `${curso.titulo} · PROMOVILIDAD`
  if (matricula.estado === 'matriculado') marcarEnProgreso(usuario.id, courseId)

  STATE.modulos   = [...modulos].sort(ordenModulo)
  STATE.estados   = new Map(estados.map(e => [e.class_id, e]))
  STATE.progreso  = progreso
  STATE.resultado = resultado
  STATE.trabajo   = trabajo

  const clases = await getClasesDelCurso(STATE.modulos.map(m => m.id), courseId)
  const pos = (c) => STATE.estados.get(c.id)?.posicion ?? 1e9
  STATE.todasClases = clases.sort((a, b) => pos(a) - pos(b))

  actualizarProgreso()
  renderResultado()
  renderTrabajo()
  ocultarCarga()

  if (STATE.modulos.length === 0 || STATE.todasClases.length === 0) {
    renderSidebar()
    if (STATE.modulos.length === 0) {
      document.getElementById('sb-nav').innerHTML = '<div style="padding:16px;font-size:12px;color:var(--muted)">Este curso todavía no tiene módulos.</div>'
    }
    document.getElementById('ph-txt').textContent = 'Este curso todavía no tiene clases publicadas.'
    actualizarBotonesClase()
    actualizarPestanas()
    return true
  }

  const abiertas = STATE.todasClases.filter(c => est(c)?.desbloqueada)
  const pedida   = new URLSearchParams(location.search).get('clase')
  const destino  = abiertas.find(c => c.id === pedida)
    || abiertas.find(c => !est(c).hecha) || abiertas[abiertas.length - 1] || STATE.todasClases[0]
  await abrirModulo(STATE.modulos.find(m => m.id === destino.module_id), destino)
  return true
}

async function refrescarEstado() {
  const cid = STATE.cursoActual?.id
  if (!cid) return
  const [estados, resultado, progreso, intentos] = await Promise.all([
    getMisClases(cid), getMiResultado(cid), getProgreso(STATE.usuario.id, cid),
    getMisIntentosQuiz(cid),
    completarContenido(STATE.todasClases || [], cid),
  ])
  STATE.intentosQuiz = new Map(intentos.map(x => [x.class_id, x]))
  STATE.estados   = new Map(estados.map(e => [e.class_id, e]))
  STATE.resultado = resultado
  STATE.progreso  = progreso
  renderSidebar(); actualizarProgreso(); actualizarNavegacion()
  renderResultado(); renderTrabajo(); actualizarBotonesClase(); actualizarQuizStatus()
}

async function abrirModulo(modulo, clase = null) {
  if (!modulo) return
  STATE.moduloActual = modulo
  STATE.clases = STATE.todasClases.filter(c => c.module_id === modulo.id)
  document.getElementById('tb-title').textContent = `Módulo ${STATE.modulos.indexOf(modulo) + 1} · ${modulo.titulo}`
  const destino = clase
    || STATE.clases.find(c => est(c)?.desbloqueada && !est(c)?.hecha)
    || STATE.clases.filter(c => est(c)?.desbloqueada).pop()
    || null
  if (destino) await cargarClase(destino)
  else {
    STATE.claseActual = null
    renderSidebar()
    if (STATE.clases.length) toast('Este módulo se abre cuando completes las clases anteriores', 'wa', 4500)
  }
}

function parseVideo(clase) {
  return parseVideoUrl(clase.video_url || clase.youtube_id)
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

const clavePosicion = (classId) => `pmv_pos_${STATE.usuario?.id || 'x'}_${classId}`
function leerPosicion(classId) {
  try {
    const v = Number(localStorage.getItem(clavePosicion(classId)))
    return Number.isFinite(v) && v > 0 ? v : null
  } catch { return null }
}
function guardarPosicion() {
  const seg = STATE.seguimiento
  if (!seg || !STATE.player?.getCurrentTime) return
  try {
    const t = Math.floor(STATE.player.getCurrentTime() || 0)
    const dur = Math.floor(STATE.player.getDuration?.() || 0)
    if (dur && t >= dur - 10) localStorage.removeItem(clavePosicion(seg.classId))
    else if (t > 0) localStorage.setItem(clavePosicion(seg.classId), String(t))
  } catch {   }
}

const claveVistos = (classId) => `pmv_vistos_${STATE.usuario?.id || 'x'}_${classId}`
function leerVistos(classId, enServidor) {
  try {
    const [v, base] = String(localStorage.getItem(claveVistos(classId)) || '').split('|').map(Number)
    if (!Number.isFinite(v) || v <= 0 || !Number.isFinite(base) || enServidor < base) return 0
    return Math.floor(v)
  } catch { return 0 }
}
function guardarVistos(seg) {
  try {
    if (seg.completada) localStorage.removeItem(claveVistos(seg.classId))
    else localStorage.setItem(claveVistos(seg.classId), `${seg.segundos}|${seg.guardado}`)
  } catch {   }
}

async function guardarAvance() {
  const seg = STATE.seguimiento
  if (!seg || seg.completada || seg.enviando || seg.segundos === seg.guardado) return false
  seg.enviando = true
  seg.guardado = seg.segundos
  const { data } = await registrarAvance(seg.classId, seg.segundos)
  seg.enviando = false
  if (data?.completada && !seg.completada) { seg.completada = true; guardarVistos(seg); return true }
  return false
}

async function detenerSeguimiento() {
  guardarPosicion()
  clearInterval(STATE.videoInterval)
  STATE.videoInterval = null
  await guardarAvance()
  STATE.seguimiento = null
  if (STATE.player) {
    try { STATE.player.destroy() } catch {   }
    STATE.player = null
  }
}

async function cargarClase(clase) {
  if (!est(clase)?.desbloqueada) {
    toast('Esta clase se abre cuando completes la anterior (video y examen)', 'wa', 4500)
    return
  }
  const miCarga = ++STATE.cargaId
  await detenerSeguimiento()
  STATE.claseActual = clase

  const min = Math.round((clase.duracion_seg || 0) / 60)
  document.getElementById('tb-sub').textContent = clase.titulo + (min ? ` · ${min} min` : '')

  const wrap       = document.getElementById('v-wrap')
  const ph         = document.getElementById('v-ph')
  const panelDesc  = document.getElementById('panel-descripcion')
  const panelTexto = document.getElementById('panel-texto-video')
  const extLink    = document.getElementById('yt-link')
  const descCard   = document.getElementById('clase-desc')
  wrap.querySelectorAll('iframe, #yt-player').forEach(el => el.remove())
  if (panelTexto) panelTexto.style.display = 'none'

  renderSidebar()
  actualizarNavegacion()
  mostrarRecursos(clase)
  mostrarMisConsultas(clase)
  actualizarBotonesClase()
  actualizarQuizStatus()

  const previo = STATE.progreso.find(p => p.class_id === clase.id)
  registrarAvance(clase.id, previo?.segundos_vistos || 0).then(() => {
    const e = est(clase)
    if (e?.actualizada) { e.actualizada = false; renderSidebar() }
  })

  const video = parseVideo(clase)

  if (descCard) {
    descCard.hidden = !(video && clase.descripcion)
    if (video && clase.descripcion) descCard.innerHTML = `<strong>Sobre esta clase</strong>${esc(clase.descripcion)}`
  }
  actualizarPestanas()

  if (!video) {
    ph.style.display = 'none'
    wrap.style.display = 'none'
    if (extLink) extLink.style.display = 'none'
    if (panelDesc) {
      panelDesc.style.display = 'block'
      document.getElementById('desc-titulo').textContent = clase.titulo
      document.getElementById('desc-texto').textContent =
        clase.descripcion || STATE.moduloActual?.descripcion || 'Revisa los materiales de esta clase y luego pulsa "Completar clase".'
    }
    return
  }

  if (panelDesc) panelDesc.style.display = 'none'
  wrap.style.display = ''
  ph.style.display = 'none'

  if (video.tipo === 'drive') {
    const iframe = document.createElement('iframe')
    iframe.src = `https://drive.google.com/file/d/${encodeURIComponent(video.id)}/preview`
    iframe.allow = 'autoplay; encrypted-media'
    iframe.allowFullscreen = true
    wrap.appendChild(iframe)
    if (extLink) {
      extLink.style.display = ''
      extLink.href = `https://drive.google.com/file/d/${encodeURIComponent(video.id)}/view`
      extLink.innerHTML = '<i class="fa-brands fa-google-drive" style="color:#1fa463"></i> Abrir en Drive'
    }
    return
  }

  if (extLink) {
    extLink.style.display = ''
    extLink.href = `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`
    extLink.innerHTML = '<i class="fa-brands fa-youtube" style="color:#ff0000"></i> YouTube'
  }

  const div = document.createElement('div')
  div.id = 'yt-player'
  wrap.appendChild(div)

  const YT = await cargarYouTubeAPI()
  if (miCarga !== STATE.cargaId) return

  const enServidor = previo?.segundos_vistos || 0
  const vistos = est(clase)?.completada ? enServidor : Math.max(enServidor, leerVistos(clase.id, enServidor))
  STATE.seguimiento = {
    classId:    clase.id,
    segundos:   vistos,
    acumulado:  vistos,
    guardado:   enServidor,
    completada: !!est(clase)?.completada,
    enviando:   false,
    ultimo:     null,
    avisoFin:   false,
  }

  if (vistos > enServidor) {
    guardarAvance().then(async (completo) => {
      if (!completo || miCarga !== STATE.cargaId) return
      toast('Clase completada.' + (est(clase)?.tiene_quiz ? ' Ya puedes rendir el examen.' : ''), 'ok', 4500)
      await refrescarEstado()
    })
  }

  const visto  = previo?.segundos_vistos || 0
  const exacta = leerPosicion(clase.id)
  const base   = exacta ?? (est(clase)?.completada ? 0 : visto)
  const inicio = base > 10 && (!clase.duracion_seg || base < clase.duracion_seg - 10)
    ? Math.max(0, Math.floor(base) - 3) : 0

  const duracion = clase.duracion_seg || 0
  const minimo   = duracion > 0 ? minimoParaCompletar(duracion) : 0
  const lectura  = () => ({ video: STATE.player?.getCurrentTime?.() || 0, real: performance.now() })
  const sumarTramo = (seg) => {
    if (!seg.ultimo) return
    const ahora = lectura()
    const dv = ahora.video - seg.ultimo.video
    const dr = (ahora.real - seg.ultimo.real) / 1000
    if (dv > 0 && dv < 5) seg.acumulado += Math.min(dv, dr)
    seg.ultimo = ahora
  }

  const revisarConteo = async (seg) => {
    const antes = seg.segundos
    seg.segundos = Math.max(seg.segundos, Math.floor(seg.acumulado))
    if (seg.segundos !== antes) {
      guardarVistos(seg)
      if (Math.floor(seg.segundos / 5) !== Math.floor(antes / 5)) guardarPosicion()
    }
    const llego = minimo > 0 && seg.segundos >= minimo
    if (seg.enviando || seg.segundos <= seg.guardado) return
    if (!llego && seg.segundos - seg.guardado < GUARDAR_CADA_SEG) return
    const completo = await guardarAvance()
    if (completo) {
      toast('Clase completada.' + (est(clase)?.tiene_quiz ? ' Ya puedes rendir el examen.' : ''), 'ok', 4500)
      await refrescarEstado()
    }
  }
  const alCambiarEstado = (estado) => {
    const seg = STATE.seguimiento
    if (!seg || seg.completada || seg.classId !== clase.id) return
    if (estado === YT.PlayerState.PLAYING) {
      seg.avisoFin = false
      if (!seg.ultimo) seg.ultimo = lectura()
      return
    }
    sumarTramo(seg)
    seg.ultimo = null
    revisarConteo(seg)

    if (estado === YT.PlayerState.ENDED && minimo > 0 && !seg.avisoFin) {
      const falta = minimo - seg.segundos
      if (falta > 0) {
        seg.avisoFin = true
        toast(`Te faltan ${falta} s de video por ver para completar la clase. Retrocede un poco y dale play.`, 'wa', 8000)
      }
    }
  }

  const alCambiarVelocidad = (vel) => {
    const seg = STATE.seguimiento
    if (!seg || seg.completada || seg.classId !== clase.id || !(vel > 1)) return
    try { STATE.player.setPlaybackRate(1) } catch {   }
    toast('Para completar la clase, el video se ve a velocidad normal. En el repaso puedes acelerarlo.', '', 6000)
  }

  STATE.player = new YT.Player('yt-player', {
    videoId: video.id,
    playerVars: { rel: 0, modestbranding: 1, playsinline: 1, start: inicio },
    events: {
      onStateChange:        (e) => alCambiarEstado(e.data),
      onPlaybackRateChange: (e) => alCambiarVelocidad(e.data),
    },
  })
  if (inicio) toast(`Al darle play, sigues desde el minuto ${Math.floor(inicio / 60)}:${String(inicio % 60).padStart(2, '0')}`, '', 5000)

  STATE.videoInterval = setInterval(() => {
    const seg = STATE.seguimiento
    if (!seg || seg.completada || !STATE.player?.getPlayerState) return
    const estado = STATE.player.getPlayerState()
    if (estado === YT.PlayerState.PLAYING) {
      if (seg.ultimo) sumarTramo(seg)
      else seg.ultimo = lectura()
    } else if (seg.ultimo) {
      sumarTramo(seg)
      seg.ultimo = null
    }
    revisarConteo(seg)
  }, 500)
}

function mostrarRecursos(clase) {
  const card  = document.getElementById('card-recursos')
  const lista = document.getElementById('lista-recursos')
  if (!card || !lista) return
  let recursos = []
  try {
    if (clase.recursos && clase.recursos !== '[]') {
      recursos = typeof clase.recursos === 'string' ? JSON.parse(clase.recursos) : clase.recursos
    }
  } catch { recursos = [] }
  if (!Array.isArray(recursos) || recursos.length === 0) { card.style.display = 'none'; return }

  const iconos = {
    pdf:   ['fa-solid fa-file-pdf',        '#dc2626'],
    docx:  ['fa-solid fa-file-word',       '#2563eb'],
    xlsx:  ['fa-solid fa-file-excel',      '#16a34a'],
    pptx:  ['fa-solid fa-file-powerpoint', '#d97706'],
    drive: ['fa-brands fa-google-drive',   '#1fa463'],
    link:  ['fa-solid fa-link',            'var(--blue)'],
  }
  card.style.display = 'block'
  lista.innerHTML = recursos.map(r => {
    const url  = urlSegura(r.url || '#')
    const tipo = r.tipo || (/(drive|docs)\.google\.com/.test(url) ? 'drive' : 'link')
    const [icono, color] = iconos[tipo] || ['fa-solid fa-file', 'var(--muted)']
    return `<a class="recurso" href="${esc(url)}" target="_blank" rel="noopener">
      <i class="${icono}" style="color:${color}"></i>
      <span>${esc(r.nombre || 'Abrir archivo')}</span>
      <i class="fa-solid fa-arrow-up-right-from-square recurso-ext"></i>
    </a>`
  }).join('')
}

async function mostrarMisConsultas(clase) {
  const el = document.getElementById('mis-consultas')
  if (!el || !clase) return
  const lista = await getConsultas(STATE.usuario.id, clase.id)
  if (STATE.claseActual?.id !== clase.id) return
  const nCons = document.getElementById('n-cons')
  if (nCons) nCons.textContent = lista.length || ''
  if (!lista.length) { el.innerHTML = ''; return }
  el.innerHTML = `<div class="mc-titulo">Tus consultas en esta clase</div>` + lista.map(c => `
    <div class="mc-item">
      <div class="mc-preg">${esc(c.pregunta)}</div>
      ${c.respondida
        ? `<div class="mc-resp"><strong><i class="fa-solid fa-reply"></i> Respuesta del profesor</strong>${esc(c.respuesta)}</div>`
        : '<div class="mc-espera"><i class="fa-regular fa-clock"></i> Esperando respuesta</div>'}
      <div class="mc-fecha">${formatFecha(c.created_at)}</div>
    </div>`).join('')
}

function renderSidebar() {
  const nav = document.getElementById('sb-nav')
  if (!nav) return

  nav.innerHTML = STATE.modulos.map((m, i) => {
    const clasesMod = STATE.todasClases.filter(c => c.module_id === m.id)
    const hechas    = clasesMod.filter(c => est(c)?.hecha).length
    const isOpen    = STATE.moduloActual?.id === m.id
    const modDone   = clasesMod.length > 0 && hechas === clasesMod.length
    const modLock   = clasesMod.length > 0 && clasesMod.every(c => !est(c)?.desbloqueada)
    const pct       = clasesMod.length ? Math.round(hechas / clasesMod.length * 100) : 0
    const num = modDone ? '<i class="fa-solid fa-check"></i>'
              : modLock ? '<i class="fa-solid fa-lock"></i>'
              : (i + 1)

    const lista = isOpen ? clasesMod.map((c, k) => {
      const e      = est(c)
      const lock   = !e?.desbloqueada
      const active = STATE.claseActual?.id === c.id
      const estado = lock ? ' bloqueada' : e?.hecha ? ' hecha' : ''
      const icono  = lock ? '<i class="fa-solid fa-lock"></i>'
                   : e?.hecha ? '<i class="fa-solid fa-check"></i>'
                   : active ? '<i class="fa-solid fa-play"></i>'
                   : ''
      const min    = c.duracion_seg ? Math.max(1, Math.round(c.duracion_seg / 60)) : 0
      const meta   = [`Clase ${k + 1}`]
      if (min) meta.push(`<i class="fa-regular fa-clock"></i> ${min} min`)
      if (e?.tiene_quiz) meta.push('<i class="fa-regular fa-circle-question"></i> Examen')
      const titulo = lock ? 'Se abre al completar la clase anterior (video y examen)' : ''
      return `<li><button class="tl-clase${estado}${active ? ' actual' : ''}"
                data-clase="${esc(c.id)}" title="${titulo}" ${lock ? 'aria-disabled="true"' : ''} ${active ? 'aria-current="true"' : ''}>
        <span class="tl-punto">${icono}</span>
        <span class="tl-txt">
          <span class="tl-tit">${esc(c.titulo)}</span>
          <span class="tl-meta">${meta.join('<span class="tl-sep">·</span>')}${e?.actualizada ? '<span class="tl-chip" title="El profesor actualizó esta clase">Actualizada</span>' : ''}</span>
        </span>
      </button></li>`
    }).join('') : ''

    return `<section class="tl-mod${isOpen ? ' abierto' : ''}${modDone ? ' hecho' : ''}${modLock ? ' bloqueado' : ''}">
      <button class="tl-mod-btn" data-modulo="${esc(m.id)}" aria-expanded="${isOpen}">
        <span class="tl-mod-num">${num}</span>
        <span class="tl-mod-txt">
          <span class="tl-mod-tit">${esc(m.titulo)}</span>
          <span class="tl-mod-sub">${hechas} de ${clasesMod.length} clase${clasesMod.length === 1 ? '' : 's'}</span>
        </span>
        <i class="fa-solid fa-chevron-down tl-chev"></i>
      </button>
      <div class="tl-barra"><span style="width:${pct}%"></span></div>
      ${isOpen ? `<ol class="tl-lista">${lista}</ol>` : ''}
    </section>`
  }).join('')
}

function actualizarNavegacion() {
  const idx  = STATE.todasClases.findIndex(c => c.id === STATE.claseActual?.id)
  const sig  = STATE.todasClases[idx + 1]
  const prev = document.getElementById('btn-prev')
  const next = document.getElementById('btn-next')
  if (prev) prev.disabled = idx <= 0
  if (next) {
    next.disabled = idx < 0 || !sig
    next.title = sig && !est(sig)?.desbloqueada ? 'Completa esta clase (y su examen) para continuar' : ''
  }
}

async function moverClase(delta) {
  const idx = STATE.todasClases.findIndex(c => c.id === STATE.claseActual?.id)
  const destino = STATE.todasClases[idx + delta]
  if (!destino) return
  if (!est(destino)?.desbloqueada) {
    toast('Primero completa esta clase' + (est(STATE.claseActual)?.tiene_quiz ? ' y rinde su examen' : '') + '', 'wa', 4500)
    return
  }
  if (destino.module_id !== STATE.moduloActual?.id) {
    await abrirModulo(STATE.modulos.find(m => m.id === destino.module_id), destino)
  } else {
    await cargarClase(destino)
  }
}

function actualizarProgreso() {
  const r     = STATE.resultado
  const total = r?.total_clases ?? STATE.todasClases.length
  const done  = r?.clases_completadas ?? 0
  const pct   = total > 0 ? Math.round(done / total * 100) : 0
  const fill  = document.getElementById('prog-fill')
  const label = document.getElementById('prog-label')
  if (fill)  fill.style.width  = pct + '%'
  if (label) label.textContent = `${done} de ${total} clase${total === 1 ? '' : 's'}`
  const pctEl = document.getElementById('prog-pct')
  if (pctEl) pctEl.textContent = `${pct} %`
}

function actualizarBotonesClase() {
  const btn = document.getElementById('btn-completar')
  if (!btn) return
  const c = STATE.claseActual
  const e = est(c)
  const video  = c ? parseVideo(c) : null
  const manual = !!c && (!video || video.tipo === 'drive' || !c.duracion_seg)
  btn.hidden = !c || !manual || !!e?.completada
}

function actualizarQuizStatus() {
  const c = STATE.claseActual
  const e = est(c)
  const wrap    = document.querySelector('.qs-wrap')
  const scoreEl = document.getElementById('qs-score')
  const labelEl = document.getElementById('qs-label')
  const fillEl  = document.getElementById('qs-fill')
  const btnTop  = document.getElementById('btn-quiz')
  const btn2    = document.getElementById('btn-quiz2')
  if (!scoreEl) return

  const tiene = !!e?.tiene_quiz
  if (wrap)   wrap.hidden   = !tiene
  if (btnTop) btnTop.hidden = !tiene
  if (!tiene) return

  const it = intentosDe(c)
  const puede = e.completada && (!e.quiz_rendido || it.puedeOtro)
  ;[btnTop, btn2].filter(Boolean).forEach(b => { b.disabled = !puede })
  if (btnTop) btnTop.innerHTML = e.quiz_rendido && it.puedeOtro
    ? '<i class="fa-solid fa-clipboard-question"></i> 2.º intento' : '<i class="fa-solid fa-clipboard-question"></i> Rendir examen'
  if (e.quiz_rendido) {
    scoreEl.textContent = e.mejor_nota + '/20'
    labelEl.textContent = (e.mejor_nota >= NOTA_MINIMA ? 'Aprobado' : 'Por debajo de 12')
      + ` · ${it.usados} de 2 intentos` + (it.puedeOtro ? ' · puedes mejorar tu nota (queda la mayor)' : '')
    fillEl.style.width  = (e.mejor_nota / 20 * 100) + '%'
    if (btn2) btn2.textContent = it.puedeOtro ? 'Rendir 2.º intento' : 'Examen rendido'
  } else if (!e.completada) {
    scoreEl.textContent = '—'
    labelEl.textContent = 'Primero termina la clase (video o lectura)'
    fillEl.style.width  = '0%'
    if (btn2) btn2.textContent = 'Iniciar examen'
  } else {
    scoreEl.textContent = '—'
    labelEl.textContent = `Listo para rendir · 2 intentos, queda la mayor nota · mínimo ${NOTA_MINIMA}/20`
    fillEl.style.width  = '0%'
    if (btn2) btn2.textContent = 'Iniciar examen'
  }
  actualizarPestanas()
}

function actualizarPestanas() {
  const tabs = document.querySelector('.aula-tabs')
  if (!tabs) return
  const $ = (id) => document.getElementById(id)
  const e = est(STATE.claseActual)

  const hayDesc = !$('clase-desc')?.hidden
  const nMat    = $('lista-recursos')?.children.length || 0
  const hayMat  = $('card-recursos')?.style.display !== 'none' && nMat > 0
  const hayQuiz = !!e?.tiene_quiz

  $('t-desc').hidden = !hayDesc
  $('t-mat').hidden  = !hayMat
  $('t-quiz').hidden = !hayQuiz
  $('n-mat').textContent = hayMat ? nMat : ''
  $('mat-vacio').hidden  = hayMat

  $('p-quiz').hidden = !(hayQuiz && e?.completada && !e?.quiz_rendido)

  const visibles = [...tabs.querySelectorAll('.aula-tab')].filter(t => !t.hidden).map(t => t.dataset.tab)
  const elegida  = visibles.includes(STATE.tabAula) ? STATE.tabAula : visibles[0]
  mostrarPestana(elegida, false)
}

function mostrarPestana(tab, recordar = true) {
  if (!tab) return
  if (recordar) STATE.tabAula = tab
  document.querySelectorAll('.aula-tab').forEach(t => {
    const activa = t.dataset.tab === tab
    t.classList.toggle('activa', activa)
    t.setAttribute('aria-selected', activa)
  })
  document.querySelectorAll('.aula-panel').forEach(pnl => { pnl.hidden = pnl.id !== 'tab-' + tab })
}

function renderAvisoCurso() {
  const el = document.getElementById('aviso-curso')
  const r  = STATE.resultado
  if (!el) return
  const enlace = `curso.html?curso=${encodeURIComponent(STATE.cursoActual?.id || '')}`
  const avisos = {
    aprobado:    ['ok',   'fa-solid fa-award', '¡Aprobaste el curso! Revisa tu resultado en el detalle del curso.', 'Ver mi resultado'],
    desaprobado: ['mal',  'fa-solid fa-circle-exclamation', `Tu promedio quedó por debajo de ${NOTA_MINIMA}. Desde el detalle del curso puedes volver a darlo.`, 'Ver opciones'],
    falta_trabajo: r?.trabajo_estado === 'pendiente'
      ? ['info', 'fa-solid fa-hourglass-half', 'Tu trabajo final está en revisión. Te avisaremos el resultado en el detalle del curso.', 'Ver estado']
      : ['aviso', 'fa-solid fa-file-circle-check', r?.trabajo_estado === 'desaprobado'
          ? 'El profesor observó tu trabajo final. Revisa el comentario y envía el enlace corregido.'
          : 'Terminaste las clases y exámenes. Envía tu trabajo final desde el detalle del curso.', 'Ir al trabajo final'],
  }
  const a = r && avisos[r.estado]
  el.hidden = !a
  if (!a) return
  el.className = `aviso-curso av-${a[0]}`
  el.innerHTML = `<i class="${a[1]}"></i><span>${esc(a[2])}</span><a class="btn btn-sm" href="${enlace}">${esc(a[3])}</a>`
}

function renderResultado() {
  renderAvisoCurso()
  const r = STATE.resultado
  const $ = (id) => document.getElementById(id)
  if (!r || !$('res-estado')) return

  const tEstado = r.trabajo_estado
  const faltaTrabajo = tEstado === 'pendiente' ? 'Trabajo en revisión'
                     : tEstado === 'desaprobado' ? 'Trabajo observado'
                     : 'Falta trabajo final'
  const etiquetas = {
    en_curso: 'En curso', aprobado: 'Aprobado', desaprobado: 'Desaprobado', falta_trabajo: faltaTrabajo,
  }
  $('res-estado').className   = 'res-estado re-' + r.estado + (r.estado === 'falta_trabajo' && tEstado === 'pendiente' ? ' re-trab-revision' : '')
  $('res-estado').textContent = etiquetas[r.estado] || r.estado
  $('res-clases').textContent  = `${r.clases_completadas} / ${r.total_clases}`
  $('res-quizzes').textContent = r.total_quizzes ? `${r.quizzes_rendidos} / ${r.total_quizzes}` : 'Sin exámenes'
  $('res-promedio').textContent = r.total_quizzes ? `${r.promedio ?? 0} / 20` : '—'
  $('res-intento-row').hidden = !(r.intento > 1)
  $('res-intento').textContent = r.intento

  const mensajes = {
    en_curso: r.total_quizzes
      ? `Necesitas ${NOTA_MINIMA} de promedio. Los exámenes que no rindas cuentan como 0.`
      : 'Completa todas las clases para terminar el curso.',
    desaprobado: r.quizzes_con_otro_intento > 0
      ? `Tu promedio quedó bajo ${NOTA_MINIMA}. Puedes subirlo con el 2.º intento de ${r.quizzes_con_otro_intento} examen(es), o volver a dar el curso.`
      : `Tu promedio quedó por debajo de ${NOTA_MINIMA}. Puedes volver a dar el curso: se reinicia tu avance y tus exámenes.`,
    falta_trabajo: tEstado === 'pendiente'
      ? 'Aprobaste los exámenes y ya enviaste tu trabajo final. El profesor lo está revisando.'
      : tEstado === 'desaprobado'
        ? 'Aprobaste los exámenes. El profesor observó tu trabajo final: revisa el comentario y envía el enlace corregido.'
        : 'Aprobaste los exámenes. Solo te falta enviar tu trabajo final.',
    aprobado: '¡Felicitaciones! Aprobaste el curso. El equipo PROMOVILIDAD emitirá tu constancia.',
  }

  const cert = r.estado === 'aprobado' && STATE.certificado?.aprobado && STATE.certificado?.nombre_alumno
    ? STATE.certificado : null
  if (cert) mensajes.aprobado = '¡Felicitaciones! Aprobaste el curso y tu constancia ya está lista.'

  const msgAcceso = r.acceso === 'antes_inicio'
      ? `Tu curso empieza el ${fmtDia(r.edicion_inicio)}. Ese día se abren las clases.`
    : r.acceso === 'cerrada'
      ? `La edición ${r.edicion} cerró el ${fmtDia(r.edicion_cierre)} y no culminaste el curso. ${textoSiguienteEdicion()}`
    : ''
  $('res-msg').textContent = msgAcceso || mensajes[r.estado] || ''
  $('btn-reiniciar').hidden = r.estado !== 'desaprobado' || !!msgAcceso

  const sig = r.acceso === 'cerrada' ? siguienteEdicion() : null
  if ($('btn-reinscribir')) {
    $('btn-reinscribir').hidden = sig?.tipo !== 'abierta'
    if (sig?.tipo === 'abierta') $('btn-reinscribir-txt').textContent = `Inscribirme en la edición ${sig.edicion.nombre}`
  }
  if ($('res-constancia')) {
    $('res-constancia').hidden = !cert
    if (cert) {
      $('res-const-nombre').textContent = cert.nombre_alumno
      $('res-const-codigo').textContent = cert.codigo_verificacion
    }
  }
}

function siguienteEdicion() {
  const otras = (STATE.edicionesCurso || []).filter(e => e.id !== STATE.edicionDetalle?.id)
  return otras.length ? situacionMatricula(otras) : null
}
function textoSiguienteEdicion() {
  const s = siguienteEdicion()
  if (s?.tipo === 'abierta') return `Ya puedes inscribirte en la edición ${s.edicion.nombre} (inscripciones hasta el ${fmtDia(s.edicion.inscripcion_hasta)}). Empezarás de cero.`
  if (s?.tipo === 'proxima') return `Próxima edición ${s.edicion.nombre}: inscripciones desde el ${fmtDia(s.edicion.inscripcion_desde)}.`
  return 'Podrás llevarlo en una próxima edición.'
}

function renderTrabajo() {
  const card = document.getElementById('card-trabajo')
  if (!card) return
  card.hidden = !STATE.cursoActual?.requiere_trabajo
  if (card.hidden) return

  const t = STATE.trabajo
  const form = document.getElementById('trab-form')
  const info = document.getElementById('trab-estado')
  const btn  = document.getElementById('btn-trabajo')
  const enlace = t?.enlace_url
    ? `<a href="${esc(urlSegura(t.enlace_url))}" target="_blank" rel="noopener">ver enlace</a>`
    : (t?.archivo_nombre ? esc(t.archivo_nombre) : '')

  const r = STATE.resultado
  const terminado = !!r && r.total_clases > 0
    && r.clases_completadas >= r.total_clases
    && r.quizzes_rendidos >= r.total_quizzes
  const examenesOk = !r?.total_quizzes || Number(r.promedio ?? 0) >= NOTA_MINIMA

  if (!t && terminado && !examenesOk) {
    form.hidden = true
    info.innerHTML = `<i class="fa-solid fa-lock" style="color:var(--muted)"></i>
      Se habilita cuando apruebes los exámenes (promedio ${NOTA_MINIMA} o más).
      ${r.quizzes_con_otro_intento ? 'Puedes dar el 2.º intento o volver a dar el curso.' : 'Puedes volver a dar el curso.'}`
  } else if (!t && !terminado) {
    form.hidden = true
    const faltan = [
      r ? `${r.clases_completadas}/${r.total_clases} clases` : '',
      r?.total_quizzes ? `${r.quizzes_rendidos}/${r.total_quizzes} exámenes` : '',
    ].filter(Boolean).join(' · ')
    info.innerHTML = `<i class="fa-solid fa-lock" style="color:var(--muted)"></i>
      Se habilita cuando completes todas las clases y apruebes los exámenes del curso.
      ${faltan ? `<br><strong>Llevas: ${faltan}</strong>` : ''}`
  } else if (!t) {
    form.hidden = false
    btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Enviar trabajo'
    info.innerHTML = '<span style="color:var(--verde)"><i class="fa-solid fa-circle-check"></i> Terminaste el curso: ya puedes enviar tu trabajo final.</span>'
  } else if (t.estado === 'revisado' || t.estado === 'aprobado') {
    form.hidden = true
    info.innerHTML = `<span style="color:var(--verde);font-weight:600"><i class="fa-solid fa-circle-check"></i> Conforme</span>
      · entregado el ${formatFecha(t.created_at)} (${enlace})
      ${t.comentario ? `<br><em>"${esc(t.comentario)}"</em>` : ''}`
  } else if (t.estado === 'desaprobado') {
    form.hidden = false
    btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Enviar trabajo corregido'
    info.innerHTML = `<span style="color:var(--amber);font-weight:600"><i class="fa-solid fa-triangle-exclamation"></i> Observado</span>
      ${t.comentario ? `: <em>"${esc(t.comentario)}"</em>` : ''}<br>Corrige tu trabajo y envía el nuevo enlace.`
  } else {
    form.hidden = false
    btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Reemplazar enlace'
    info.innerHTML = `<i class="fa-solid fa-hourglass-half" style="color:var(--blue)"></i>
      Enviado el ${formatFecha(t.created_at)} (${enlace}) · <strong>en revisión</strong>.
      El profesor lo revisará y lo marcará como conforme u observado.`
  }
}

function initAccionesCurso() {

  document.getElementById('btn-constancia')?.addEventListener('click', async (e) => {
    const restaurar = cargando(e.currentTarget, 'Preparando...')
    const { error } = await descargarConstancia(STATE.cursoActual.id)
    restaurar()
    if (error) toast(error, 'wa', 7000)
    else toast('Constancia descargada.', 'ok', 4000)
  })

  document.getElementById('btn-trabajo')?.addEventListener('click', async (e) => {
    const inp = document.getElementById('trab-enlace')
    const enlace = inp?.value.trim()
    if (!enlace) { toast('Pega el enlace de tu trabajo en Google Drive', 'wa'); return }
    if (!/^https:\/\/(drive|docs)\.google\.com\//i.test(enlace)) {
      toast('El enlace debe ser de Google Drive (empieza con https://drive.google.com o https://docs.google.com)', 'wa', 6000); return
    }
    if (STATE.trabajo && !confirm('Ya enviaste un trabajo. ¿Quieres reemplazarlo por este nuevo enlace?')) return
    const restaurar = cargando(e.currentTarget, 'Enviando...')
    const { error } = await entregarTrabajo(STATE.usuario.id, STATE.cursoActual.id, enlace)
    restaurar()
    if (error) { toast('No se pudo enviar: ' + error.message, 'wa', 6000); return }
    inp.value = ''
    toast('Trabajo enviado. El profesor lo revisará.', 'ok', 5000)
    STATE.trabajo = await getExamen(STATE.usuario.id, STATE.cursoActual.id)
    await STATE.refrescar?.()
  })

  document.getElementById('btn-reiniciar')?.addEventListener('click', async (e) => {
    if (!confirm('¿Volver a dar el curso?\n\nSe guardará un resumen de este intento y se reiniciará tu avance: tendrás que ver las clases y rendir los exámenes de nuevo.')) return
    const restaurar = cargando(e.currentTarget, 'Reiniciando...')
    const { data, error } = await reiniciarCurso(STATE.cursoActual.id)
    restaurar()
    if (error) { toast('No se pudo reiniciar: ' + error.message, 'wa', 6000); return }
    toast(`Empiezas el intento ${data?.intento || 2}. ¡Ánimo!`, 'ok', 4000)
    setTimeout(() => location.reload(), 1200)
  })

  document.getElementById('btn-reinscribir')?.addEventListener('click', async (e) => {
    const s = siguienteEdicion()
    if (s?.tipo !== 'abierta') return
    if (!confirm(`¿Inscribirte en la edición ${s.edicion.nombre}?\n\nEl curso va del ${fmtDia(s.edicion.inicio)} al ${fmtDia(s.edicion.cierre)}. ` +
      'Empezarás de cero: se borran tu avance, tus exámenes y tu trabajo final de la edición anterior.')) return
    const restaurar = cargando(e.currentTarget, 'Inscribiendo...')
    const { data, error } = await matricularse(STATE.usuario.id, STATE.cursoActual.id)
    restaurar()
    if (error) { toast(error.message || 'No se pudo inscribir. Intenta de nuevo.', 'wa', 7000); return }
    toast(`Te inscribiste en la edición ${data?.edicion || s.edicion.nombre}. Empiezas el curso de cero.`, 'ok', 4000)
    setTimeout(() => location.reload(), 1500)
  })
}

function initBotonesAula() {

  document.getElementById('sb-nav')?.addEventListener('click', async (e) => {
    const mod = e.target.closest('[data-modulo]')
    const cls = e.target.closest('[data-clase]')
    if (cls) {
      const c = STATE.clases.find(c => c.id === cls.dataset.clase)
      if (c) await cargarClase(c)
    } else if (mod) {
      const m = STATE.modulos.find(m => m.id === mod.dataset.modulo)
      if (m && m.id !== STATE.moduloActual?.id) await abrirModulo(m)
    }
    document.body.classList.remove('sb-abierto')
  })

  document.querySelector('.aula-tabs')?.addEventListener('click', (e) => {
    const t = e.target.closest('.aula-tab')
    if (t) mostrarPestana(t.dataset.tab)
  })

  document.getElementById('btn-menu')?.addEventListener('click', () => {
    document.body.classList.toggle('sb-abierto')
  })

  document.getElementById('btn-prev')?.addEventListener('click', () => moverClase(-1))
  document.getElementById('btn-next')?.addEventListener('click', () => moverClase(1))

  document.getElementById('btn-completar')?.addEventListener('click', async (e) => {
    const c = STATE.claseActual
    if (!c) { toast('Selecciona una clase primero'); return }
    const restaurar = cargando(e.currentTarget, 'Guardando...')
    const { data, error } = await registrarAvance(c.id, STATE.seguimiento?.segundos || 0, true)
    restaurar()
    if (error) { toast('No se pudo completar: ' + error.message, 'wa', 6000); return }
    if (!data?.completada) { toast('Termina de ver el video para completar la clase.', 'wa'); return }
    if (STATE.seguimiento) STATE.seguimiento.completada = true
    toast('Clase completada.' + (est(c)?.tiene_quiz ? ' Ya puedes rendir el examen.' : ''), 'ok', 4500)
    await refrescarEstado()
  })

  const irQuiz = async () => {
    const c = STATE.claseActual
    const e = est(c)
    if (!c) { toast('Selecciona una clase primero'); return }
    const it = intentosDe(c)
    if (e?.quiz_rendido && !it.puedeOtro) { toast('Ya usaste los intentos de este examen.', 'wa'); return }
    if (!e?.completada)  { toast('Primero termina la clase (video o lectura) para rendir el examen.', 'wa'); return }
    await detenerSeguimiento()
    sessionStorage.setItem('quiz_class_id',     c.id)
    sessionStorage.setItem('quiz_class_titulo', c.titulo)

    if (e?.quiz_rendido) sessionStorage.setItem('quiz_nuevo_intento', '1')
    else sessionStorage.removeItem('quiz_nuevo_intento')
    window.location.href = 'quiz.html'
  }

  const aviso = document.getElementById('quiz-aviso')
  const cerrarAviso = () => aviso?.classList.remove('open')
  const pedirQuiz = () => {
    const c = STATE.claseActual
    const e = est(c)
    const it = intentosDe(c)

    if (!aviso || !c || !e?.completada || (e?.quiz_rendido && !it.puedeOtro)) { irQuiz(); return }
    const segundo = !!e?.quiz_rendido
    document.getElementById('quiz-aviso-titulo').textContent = segundo ? '¿Rendir el 2.º intento?' : '¿Rendir el examen?'
    document.getElementById('quiz-aviso-clase').textContent = `Clase: ${c.titulo}`
    document.getElementById('quiz-aviso-intento').innerHTML = segundo
      ? `<strong>Último intento</strong>, queda la mayor nota (hoy ${esc(e.mejor_nota)}/20).`
      : '<strong>2 intentos</strong>, queda la mayor nota.'
    document.getElementById('quiz-aviso-confirmar').textContent = segundo ? 'Rendir 2.º intento' : 'Rendir examen'
    aviso.classList.add('open')
    document.getElementById('quiz-aviso-cancelar')?.focus()
  }
  document.getElementById('btn-quiz')?.addEventListener('click',  pedirQuiz)
  document.getElementById('btn-quiz2')?.addEventListener('click', pedirQuiz)
  document.getElementById('quiz-aviso-cancelar')?.addEventListener('click', cerrarAviso)
  aviso?.addEventListener('click', (ev) => { if (ev.target === aviso) cerrarAviso() })
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') cerrarAviso() })
  document.getElementById('quiz-aviso-confirmar')?.addEventListener('click', async (ev) => {
    const restaurar = cargando(ev.currentTarget, 'Abriendo...')
    await irQuiz()
    restaurar()
    cerrarAviso()
  })

  initAccionesCurso()

  document.getElementById('btn-consulta')?.addEventListener('click', async (e) => {
    const ta  = document.getElementById('ask-ta')
    const txt = ta?.value.trim()
    if (!txt) { toast('Escribe tu consulta primero'); return }
    if (!STATE.claseActual) { toast('Selecciona una clase primero'); return }
    const restaurar = cargando(e.currentTarget, 'Enviando...')
    const { error } = await enviarConsulta(STATE.usuario.id, STATE.claseActual.id, txt)
    restaurar()
    if (error) { toast('Error al enviar la consulta', 'wa'); return }
    ta.value = ''
    toast('Consulta enviada al profesor', 'ok')
    mostrarMisConsultas(STATE.claseActual)
  })

  window.addEventListener('pagehide', () => { guardarPosicion(); guardarAvance() })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { guardarPosicion(); guardarAvance() }
  })
}

async function initQuiz() {
  const usuario = await getUsuario()
  if (!usuario) { window.location.href = 'index.html'; return }
  STATE.usuario = usuario
  const classId = sessionStorage.getItem('quiz_class_id')
  const titulo  = sessionStorage.getItem('quiz_class_titulo') || 'esta clase'
  if (!classId) { window.location.href = 'aula.html'; return }
  document.getElementById('qz-titulo').textContent = 'Examen · ' + titulo

  const nuevo = sessionStorage.getItem('quiz_nuevo_intento') === '1'
  const { data: ini, error } = await abrirQuiz(classId, nuevo)
  sessionStorage.removeItem('quiz_nuevo_intento')
  if (error || !ini) {
    ocultarCarga()
    alert(error?.message || 'No se pudo abrir el examen.')
    window.location.href = 'aula.html'; return
  }
  if (ini.estado === 'rendido') {
    ocultarCarga()
    alert(`Ya rendiste este examen (nota ${ini.nota}/20). Si quieres dar el 2.º intento, hazlo con el botón de la clase.`)
    window.location.href = 'aula.html'; return
  }
  if (ini.estado === 'agotado') {
    ocultarCarga()
    alert(`Ya no tienes más intentos en este examen. Tu nota es ${ini.nota}/20.`)
    window.location.href = 'aula.html'; return
  }
  if (ini.estado === 'vencido') {
    ocultarCarga()
    alert(`Se acabó el tiempo de este intento. Se calificó con las respuestas que alcanzaste a marcar: ${ini.nota}/20.`)
    window.location.href = 'aula.html'; return
  }

  STATE.quizPreguntas = Array.isArray(ini.preguntas) ? ini.preguntas : []
  STATE.quizIntento   = ini.intento || 1
  if (STATE.quizPreguntas.length === 0) {
    ocultarCarga()
    alert('Esta clase no tiene examen asignado todavía.')
    window.location.href = 'aula.html'; return
  }
  if (STATE.quizIntento > 1) document.getElementById('qz-titulo').textContent = `Examen · ${titulo} · 2.º intento`

  const guardadas = Array.isArray(ini.respuestas) ? ini.respuestas : []
  STATE.quizRespuestas = STATE.quizPreguntas.map(q => Number.isInteger(guardadas[q.pos]) ? guardadas[q.pos] : undefined)
  const primeraLibre = STATE.quizRespuestas.findIndex(r => r === undefined)
  STATE.quizPreguntaActual = primeraLibre >= 0 ? primeraLibre : STATE.quizPreguntas.length - 1
  STATE.quizOpcionSeleccionada = null
  STATE.quizTerminado = false
  STATE.timerSegundos = Math.max(1, ini.segundos_restantes || 600)
  document.getElementById('timer').classList.remove('red')
  if (primeraLibre > 0) toast(`Continúas tu examen desde la pregunta ${primeraLibre + 1}`, '', 4000)

  const pintarTiempo = () => {
    const m = String(Math.floor(STATE.timerSegundos / 60)).padStart(2, '0')
    const s = String(STATE.timerSegundos % 60).padStart(2, '0')
    document.getElementById('timer-txt').textContent = m + ':' + s
    if (STATE.timerSegundos <= 60) document.getElementById('timer').classList.add('red')
  }
  pintarTiempo()
  STATE.timerInterval = setInterval(() => {
    STATE.timerSegundos--
    pintarTiempo()
    if (STATE.timerSegundos <= 0) terminarQuiz()
  }, 1000)

  renderPregunta()
  ocultarCarga()
  document.getElementById('btn-nq')?.addEventListener('click', siguientePregunta)

  document.getElementById('btn-cancelar')?.addEventListener('click', () => {
    const faltan = STATE.quizRespuestas.filter(r => r === undefined).length
    if (!confirm(`¿Entregar el examen ahora?${faltan ? `

Te faltan ${faltan} pregunta(s): contarán como incorrectas.` : ''}

${STATE.quizIntento > 1 ? 'Es tu último intento.' : 'Después podrás dar un 2.º intento opcional (queda la mayor nota).'}`)) return
    terminarQuiz()
  })

  window.addEventListener('beforeunload', (e) => {
    if (!STATE.quizTerminado) { e.preventDefault(); e.returnValue = '' }
  })

  document.addEventListener('keydown', (e) => {
    const k = e.key.toUpperCase()
    const i = KEYS.indexOf(k) >= 0 ? KEYS.indexOf(k) : ['1', '2', '3', '4'].indexOf(k)
    const opciones = STATE.quizPreguntas[STATE.quizPreguntaActual]?.opciones || []
    if (i >= 0 && i < opciones.length) elegirOpcion(i)
    if (e.key === 'Enter' && !document.getElementById('btn-nq').disabled) { e.preventDefault(); siguientePregunta() }
  })
}

const KEYS = ['A', 'B', 'C', 'D', 'E', 'F']

function renderPregunta() {
  const q = STATE.quizPreguntas[STATE.quizPreguntaActual]
  const t = STATE.quizPreguntas.length
  document.getElementById('q-tag').textContent  = `Pregunta ${STATE.quizPreguntaActual + 1} de ${t}`
  document.querySelector('.q-pts').textContent  = `${Math.round(20 / t * 10) / 10} puntos`
  document.getElementById('qz-fill').style.width = (STATE.quizPreguntaActual / t * 100) + '%'
  document.getElementById('q-text').textContent  = q.pregunta
  document.getElementById('qz-hint').textContent = 'Selecciona una respuesta'
  document.getElementById('btn-nq').disabled     = true
  document.getElementById('btn-nq').innerHTML    = STATE.quizPreguntaActual === t - 1
    ? 'Terminar <i class="fa-solid fa-flag-checkered"></i>'
    : 'Siguiente <i class="fa-solid fa-chevron-right"></i>'
  STATE.quizOpcionSeleccionada = null

  const cont = document.getElementById('q-opts')

  cont.innerHTML = (q.opciones || []).map((o, k) =>
    `<button class="opt" data-idx="${k}"><span class="ok-key">${KEYS[k]}</span><span>${esc(o.t)}</span></button>`
  ).join('')
  cont.querySelectorAll('.opt').forEach(el => {
    el.addEventListener('click', () => elegirOpcion(parseInt(el.dataset.idx)))
  })
}

function elegirOpcion(i) {
  if (STATE.quizTerminado || STATE.quizAvanzando) return
  STATE.quizOpcionSeleccionada = i
  document.querySelectorAll('.opt').forEach((el, j) => el.classList.toggle('sel', j === i))
  document.getElementById('btn-nq').disabled     = false
  document.getElementById('qz-hint').textContent = 'Respuesta seleccionada'
}

function siguientePregunta() {
  if (STATE.quizOpcionSeleccionada === null || STATE.quizTerminado || STATE.quizAvanzando) return
  STATE.quizAvanzando = true

  const q = STATE.quizPreguntas[STATE.quizPreguntaActual]
  STATE.quizRespuestas[STATE.quizPreguntaActual] = q.opciones[STATE.quizOpcionSeleccionada]?.i

  guardarRespuestasQuiz(sessionStorage.getItem('quiz_class_id'), respuestasOriginales())
  document.getElementById('btn-nq').disabled = true
  setTimeout(() => {
    STATE.quizAvanzando = false
    STATE.quizPreguntaActual++
    if (STATE.quizPreguntaActual < STATE.quizPreguntas.length) renderPregunta()
    else terminarQuiz()
  }, 200)
}

async function terminarQuiz() {
  if (STATE.quizTerminado) return
  STATE.quizTerminado = true
  clearInterval(STATE.timerInterval)
  const btn = document.getElementById('btn-nq')
  btn.disabled = true
  btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Calificando...'
  document.getElementById('qz-hint').textContent = 'Enviando tus respuestas...'

  const classId = sessionStorage.getItem('quiz_class_id')
  const { data, error } = await calificarQuiz(classId, respuestasOriginales())
  if (error) {
    alert('No se pudo guardar tu examen: ' + error.message + '\nIntenta nuevamente.')
    window.location.href = 'aula.html'
    return
  }

  const resultado = { ...data }
  if ((data?.intento || 1) > 1 && STATE.usuario?.id) {
    const notas = await getNotasIntentos(STATE.usuario.id, classId)
    resultado.nota_intento_1 = notas.find(n => n.intentos === 1)?.nota ?? null
  }
  sessionStorage.setItem('quiz_resultado', JSON.stringify(resultado))
  window.location.href = 'resultado.html'
}

function respuestasOriginales() {
  const total = STATE.quizPreguntas.reduce((m, q) => Math.max(m, q.pos + 1), 0)
  const r = Array(total).fill(null)
  STATE.quizPreguntas.forEach((q, k) => {
    if (Number.isInteger(STATE.quizRespuestas[k])) r[q.pos] = STATE.quizRespuestas[k]
  })
  return r
}

function initResultado() {
  let r = null
  try { r = JSON.parse(sessionStorage.getItem('quiz_resultado') || 'null') } catch { r = null }
  if (!r) { window.location.href = 'aula.html'; return }

  const { nota = 0, correctas = 0, total = 0, mejor_nota, intento = 1, puede_otro_intento = false,
          nota_intento_1 = null } = r

  const final   = Number.isInteger(mejor_nota) ? mejor_nota : nota
  const segundo = intento > 1

  const grande = segundo ? final : nota
  const pass   = grande >= NOTA_MINIMA
  document.getElementById('res-icon').className    = 'res-icon ' + (pass ? 'pass' : 'fail')
  document.getElementById('res-icon').innerHTML    = pass ? '<i class="fa-solid fa-check"></i>' : '<i class="fa-solid fa-rotate-left"></i>'
  document.getElementById('res-score').textContent = grande
  document.getElementById('res-score').className   = 'res-score ' + (pass ? 'pass' : 'fail')
  document.querySelector('.res-scale').textContent = segundo ? 'nota final, sobre 20 puntos' : 'sobre 20 puntos'
  document.getElementById('res-title').textContent = pass ? 'Examen aprobado' : 'Por debajo de la nota mínima'
  document.getElementById('res-sub').textContent   = segundo
    ? `${correctas} de ${total} correctas en el 2.º intento.`
    : `${correctas} de ${total} correctas${puede_otro_intento ? ' · intento 1 de 2' : ''}.`

  const bd = document.getElementById('res-bd')
  bd.hidden = !segundo
  if (segundo) bd.innerHTML = `
    <div class="rb"><span>Nota del 1.er intento</span><strong>${Number.isInteger(nota_intento_1) ? nota_intento_1 + '/20' : '—'}</strong></div>
    <div class="rb"><span>Nota del 2.º intento</span><strong>${nota}/20</strong></div>
    <div class="rb"><span><strong>Nota final</strong> (la mayor)</span><strong>${final}/20</strong></div>`
  document.getElementById('btn-aula')?.addEventListener('click', () => { window.location.href = 'aula.html' })
  document.getElementById('btn-inicio')?.addEventListener('click', () => { window.location.href = 'catalogo.html' })

  const caja = document.getElementById('res-otro')
  const acts = document.getElementById('res-acts')
  if (!puede_otro_intento || !caja) return
  document.getElementById('res-otro-nota').textContent =
    `Último intento · queda la mayor nota (hoy ${final}/20) · 10 minutos`
  caja.hidden = false
  if (acts) acts.hidden = true
  document.getElementById('res-otro-si')?.addEventListener('click', () => {
    sessionStorage.setItem('quiz_nuevo_intento', '1')
    sessionStorage.removeItem('quiz_resultado')
    window.location.href = 'quiz.html'
  })
  document.getElementById('res-otro-no')?.addEventListener('click', () => {
    caja.hidden = true
    if (acts) acts.hidden = false
    toast('Puedes dar el 2.º intento después, desde la clase.', '', 4000)
  })
}

const page = document.body.dataset.page
switch (page) {
  case 'landing':   initLanding();   break
  case 'perfil':    initPerfil();    break
  case 'pendiente': initPendiente(); break

  case 'catalogo':  document.body.dataset.vista === 'calendario' ? initCalendarioAlumno() : initCatalogo(); break
  case 'curso':     initCurso();     break
  case 'aula':      initBotonesAula(); initAula(); break
  case 'quiz':      initQuiz();      break
  case 'resultado': initResultado(); break
}
