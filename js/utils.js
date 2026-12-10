export function esc(valor) {
  if (valor === null || valor === undefined) return ''
  return String(valor)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function urlSegura(url) {
  try {
    const u = new URL(url, window.location.href)
    return ['http:', 'https:'].includes(u.protocol) ? u.href : '#'
  } catch {
    return '#'
  }
}

export function parseVideoUrl(valor) {
  const raw = String(valor || '').trim()
  if (!raw || raw === 'XXXXXXXXXX' || raw === 'null') return null

  let m = raw.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=)([\w-]{10,})/)
  if (m) return { tipo: 'drive', id: m[1] }

  m = raw.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/)
  if (m) return { tipo: 'youtube', id: m[1] }

  if (/^[\w-]{11}$/.test(raw)) return { tipo: 'youtube', id: raw }
  return null
}

export function tipoRecurso(url) {
  const u = String(url || '').toLowerCase()
  if (/(drive|docs)\.google\.com/.test(u)) return 'drive'
  const ext = (u.split('?')[0].match(/\.(pdf|docx?|xlsx?|pptx?)$/) || [])[1]
  if (!ext) return 'link'
  return { pdf: 'pdf', doc: 'docx', docx: 'docx', xls: 'xlsx', xlsx: 'xlsx', ppt: 'pptx', pptx: 'pptx' }[ext]
}

export function mostrarCarga(texto = 'Cargando...') {
  let el = document.getElementById('carga-global')
  if (!el) {
    el = document.createElement('div')
    el.id = 'carga-global'
    el.className = 'carga-global'
    el.setAttribute('role', 'status')
    el.innerHTML = '<div class="carga-caja"><div class="carga-spin"></div><p></p></div>'
    document.body.appendChild(el)
  }
  el.querySelector('p').textContent = texto
  el.classList.remove('oculta')
}
export function ocultarCarga() {
  const el = document.getElementById('carga-global')
  if (!el) return
  el.classList.add('oculta')
  setTimeout(() => { if (el.classList.contains('oculta')) el.remove() }, 300)
}

let toastTimer = null

export function toast(msg, type = '', duracion = 3200) {
  const el = document.getElementById('toast')
  if (!el) return
  const ms = Math.max(5000, Math.round(duracion * 1.5))
  if (!el.dataset.cierre) {
    el.dataset.cierre = '1'
    el.title = 'Clic para cerrar'
    el.addEventListener('click', () => { clearTimeout(toastTimer); el.classList.remove('on') })
  }

  const icono = type === 'ok' ? 'fa-circle-check' : type === 'wa' ? 'fa-circle-exclamation' : 'fa-circle-info'
  const i = document.createElement('i')
  i.className = 'fa-solid ' + icono
  const span = document.createElement('span')
  span.textContent = String(msg ?? '')
  el.replaceChildren(i, span)
  el.className = 'toast ' + (type === 'ok' ? 'ok' : type === 'wa' ? 'wa' : '')
  void el.offsetWidth
  el.classList.add('on')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => el.classList.remove('on'), ms)
}

export function initials(nombre) {
  if (!nombre) return '??'
  return nombre.trim().split(/\s+/).slice(0, 2).map(n => n[0]).join('').toUpperCase()
}

export function formatFecha(iso) {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('es-PE', {
    day: '2-digit', month: '2-digit', year: 'numeric'
  })
}

export const PERFIL_LABELS = {
  autoridades: 'Autoridades Municipales',
  tecnicos:    'Equipo Técnico Municipal',
  civil:       'Sociedad Civil',
}

export const MUNICIPALIDADES = [
  { nombre: 'Municipalidad Provincial de Abancay',          ciudad: 'Abancay',          dpto: 'Apurímac' },
  { nombre: 'Municipalidad Provincial de Arequipa',         ciudad: 'Arequipa',         dpto: 'Arequipa' },
  { nombre: 'Municipalidad Provincial de Cajamarca',        ciudad: 'Cajamarca',        dpto: 'Cajamarca' },
  { nombre: 'Municipalidad Provincial de Chachapoyas',      ciudad: 'Chachapoyas',      dpto: 'Amazonas' },
  { nombre: 'Municipalidad Provincial de Chiclayo',         ciudad: 'Chiclayo',         dpto: 'Lambayeque' },
  { nombre: 'Municipalidad Provincial de Chincha',          ciudad: 'Chincha Alta',     dpto: 'Ica' },
  { nombre: 'Municipalidad Provincial de Coronel Portillo', ciudad: 'Pucallpa',         dpto: 'Ucayali' },
  { nombre: 'Municipalidad Provincial del Cusco',           ciudad: 'Cusco',            dpto: 'Cusco' },
  { nombre: 'Municipalidad Provincial de Huamanga',         ciudad: 'Ayacucho',         dpto: 'Ayacucho' },
  { nombre: 'Municipalidad Provincial de Huancavelica',     ciudad: 'Huancavelica',     dpto: 'Huancavelica' },
  { nombre: 'Municipalidad Provincial de Huancayo',         ciudad: 'Huancayo',         dpto: 'Junín' },
  { nombre: 'Municipalidad Provincial de Huánuco',          ciudad: 'Huánuco',          dpto: 'Huánuco' },
  { nombre: 'Municipalidad Provincial de Huaral',           ciudad: 'Huaral',           dpto: 'Lima' },
  { nombre: 'Municipalidad Provincial de Huaraz',           ciudad: 'Huaraz',           dpto: 'Áncash' },
  { nombre: 'Municipalidad Provincial de Huaura',           ciudad: 'Huacho',           dpto: 'Lima' },
  { nombre: 'Municipalidad Provincial de Ica',              ciudad: 'Ica',              dpto: 'Ica' },
  { nombre: 'Municipalidad Provincial Mariscal Nieto',      ciudad: 'Moquegua',         dpto: 'Moquegua' },
  { nombre: 'Municipalidad Provincial de Maynas',           ciudad: 'Iquitos',          dpto: 'Loreto' },
  { nombre: 'Municipalidad Provincial de Moyobamba',        ciudad: 'Moyobamba',        dpto: 'San Martín' },
  { nombre: 'Municipalidad Provincial de Pasco',            ciudad: 'Cerro de Pasco',   dpto: 'Pasco' },
  { nombre: 'Municipalidad Provincial de Piura',            ciudad: 'Piura',            dpto: 'Piura' },
  { nombre: 'Municipalidad Provincial de Puno',             ciudad: 'Puno',             dpto: 'Puno' },
  { nombre: 'Municipalidad Provincial de San Martín',       ciudad: 'Tarapoto',         dpto: 'San Martín' },
  { nombre: 'Municipalidad Provincial de San Román',        ciudad: 'Juliaca',          dpto: 'Puno' },
  { nombre: 'Municipalidad Provincial del Santa',           ciudad: 'Chimbote',         dpto: 'Áncash' },
  { nombre: 'Municipalidad Provincial de Sullana',          ciudad: 'Sullana',          dpto: 'Piura' },
  { nombre: 'Municipalidad Provincial de Tacna',            ciudad: 'Tacna',            dpto: 'Tacna' },
  { nombre: 'Municipalidad Provincial de Talara',           ciudad: 'Talara',           dpto: 'Piura' },
  { nombre: 'Municipalidad Provincial de Tambopata',        ciudad: 'Puerto Maldonado', dpto: 'Madre de Dios' },
  { nombre: 'Municipalidad Provincial de Trujillo',         ciudad: 'Trujillo',         dpto: 'La Libertad' },
  { nombre: 'Municipalidad Provincial de Tumbes',           ciudad: 'Tumbes',           dpto: 'Tumbes' },
]

export const hoyLima = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })

export const fmtDia = (d) => d ? String(d).split('-').reverse().join('/') : '—'

export function situacionMatricula(edicionesDelCurso) {
  if (!edicionesDelCurso?.length) return { tipo: 'libre' }
  const hoy = hoyLima()
  const vigentes = edicionesDelCurso.filter(e => !e.cerrada)
  const abierta = vigentes
    .filter(e => e.inscripcion_desde <= hoy && hoy <= e.inscripcion_hasta)
    .sort((a, b) => (a.cierre > b.cierre ? 1 : -1))[0]
  if (abierta) return { tipo: 'abierta', edicion: abierta }
  const proxima = vigentes
    .filter(e => e.inscripcion_desde > hoy)
    .sort((a, b) => (a.inscripcion_desde > b.inscripcion_desde ? 1 : -1))[0]
  if (proxima) return { tipo: 'proxima', edicion: proxima }
  return { tipo: 'cerrada' }
}

export function cargando(btn, texto) {
  if (!btn) return () => {}
  const original = btn.innerHTML
  btn.disabled = true
  btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${esc(texto)}`
  return () => { btn.disabled = false; btn.innerHTML = original }
}

export function traducirErrorAuth(error) {
  const m = (error?.message || '').toLowerCase()
  if (m.includes('invalid login') || m.includes('invalid credentials')) return 'Usuario o contraseña incorrectos.'
  if (m.includes('email not confirmed')) return 'Aún no confirmas tu correo. Revisa tu bandeja de entrada (y la carpeta de spam).'
  if (m.includes('rate limit') || m.includes('too many')) return 'Se alcanzó el límite de correos de la plataforma. Intenta de nuevo en una hora o escribe al administrador.'
  if (m.includes('already registered')) return 'Ese correo ya tiene una cuenta registrada.'
  if (m.includes('password should be')) return 'La contraseña es muy débil. Usa al menos 8 caracteres.'
  if (m.includes('same password') || m.includes('different from the old')) return 'La nueva contraseña debe ser distinta a la anterior.'
  if (m.includes('session') && m.includes('missing')) return 'El enlace expiró o ya fue usado. Solicita uno nuevo.'
  return error?.message || 'Ocurrió un error inesperado.'
}

export const PORTADAS = [
  { archivo: 'movilidad',  nombre: 'Movilidad sostenible' },
  { archivo: 'modelos',    nombre: 'Modelos de transporte' },
  { archivo: 'rutas',      nombre: 'Plan regulador de rutas' },
  { archivo: 'gei',        nombre: 'Inventario de GEI' },
  { archivo: 'pp0148',     nombre: 'PP 0148' },
  { archivo: 'clima',      nombre: 'Cambio climático' },
  { archivo: 'acoso',      nombre: 'Acoso en el transporte' },
  { archivo: 'innovacion', nombre: 'Rutas de innovación' },
  { archivo: 'fonamus',    nombre: 'FONAMUS' },
]
export const rutaPortada = (archivo) => `assets/portadas/${archivo}.webp`

const PORTADAS_AUTO = [
  [/acoso/i, 'acoso'], [/innovaci|calidad/i, 'innovacion'], [/fonamus/i, 'fonamus'],
  [/0148/, 'pp0148'], [/clim/i, 'clima'], [/\bgei\b|invernadero/i, 'gei'],
  [/regulador|rutas/i, 'rutas'], [/modelo/i, 'modelos'], [/movilidad|sostenible/i, 'movilidad'],
]

export function portadaUrl(curso) {
  const url = String(curso?.imagen_url || '').trim()
  if (/^assets\/[\w\-/]+\.(webp|png|jpe?g)$/i.test(url) || /^https:\/\//i.test(url)) return url
  const hallada = PORTADAS_AUTO.find(([re]) => re.test(curso?.titulo || ''))
  return hallada ? rutaPortada(hallada[1]) : ''
}
