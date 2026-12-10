import { esc, urlSegura } from './utils.js?v=202612101830'

export const TIPOS_CRONO = [
  ['reunion', 'Sesión en vivo',   'fa-solid fa-video'],
  ['modulo',  'Inicio de módulo', 'fa-solid fa-layer-group'],
  ['limite',  'Fecha límite',     'fa-solid fa-flag-checkered'],
  ['otro',    'Otro',             'fa-regular fa-calendar'],
]
export const tipoCrono = (t) => TIPOS_CRONO.find(x => x[0] === t) || TIPOS_CRONO[3]
export const hhmm = (h) => h ? String(h).slice(0, 5) : ''
export const horasTexto = (x) => x.hora ? `${hhmm(x.hora)}${x.hora_fin ? ' a ' + hhmm(x.hora_fin) : ''}` : ''
export const enlaceOk = (u) => (u && /^https:\/\//i.test(u) && !/\s/.test(u) && urlSegura(u) !== '#') ? urlSegura(u) : ''

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre']
const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const pad = (n) => String(n).padStart(2, '0')
export const iso = (a, m, d) => `${a}-${pad(m + 1)}-${pad(d)}`
export const nombreMes = (a, m) => `${MESES[m][0].toUpperCase()}${MESES[m].slice(1)} ${a}`
export const diaTexto = (d) => new Date(d + 'T12:00:00Z')
  .toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
  .replace(/^./, c => c.toUpperCase())

export function sumarDias(d, n) {
  const f = new Date(d + 'T12:00:00Z')
  f.setUTCDate(f.getUTCDate() + n)
  return f.toISOString().slice(0, 10)
}

export const ordenEventos = (a, b) => (a.fecha || '').localeCompare(b.fecha || '')
  || (a.hora ? 1 : 0) - (b.hora ? 1 : 0) || String(a.hora || '').localeCompare(String(b.hora || ''))
  || String(a.titulo).localeCompare(String(b.titulo))

export function enlaceGoogle(ev) {
  const f = ev.fecha.replace(/-/g, '')
  let fechas
  if (ev.hora) {
    const ini = hhmm(ev.hora).replace(':', '')
    let fin = ev.hora_fin ? hhmm(ev.hora_fin).replace(':', '') : null
    if (!fin) { const h = Math.min(23, +ini.slice(0, 2) + 1); fin = pad(h) + ini.slice(2) }
    fechas = `${f}T${ini}00/${f}T${fin}00`
  } else {
    fechas = `${f}/${sumarDias(ev.fecha, 1).replace(/-/g, '')}`
  }
  const meet = enlaceOk(ev.enlace_meet)
  const detalle = [ev.curso ? `${ev.curso}${ev.edicion ? ' · Edición ' + ev.edicion : ''}` : '', ev.descripcion || '', meet ? 'Enlace: ' + meet : '']
    .filter(Boolean).join('\n')
  const p = new URLSearchParams({ action: 'TEMPLATE', text: ev.titulo, dates: fechas, ctz: 'America/Lima', details: detalle })
  if (meet) p.set('location', meet)
  return 'https://calendar.google.com/calendar/render?' + p.toString()
}

export function htmlMes({ anio, mes, eventos, hoy, seleccionado, max = 3 }) {
  const porDia = new Map()
  for (const e of eventos) {
    if (!porDia.has(e.fecha)) porDia.set(e.fecha, [])
    porDia.get(e.fecha).push(e)
  }
  const primero = new Date(Date.UTC(anio, mes, 1))
  const inicioSemana = (primero.getUTCDay() + 6) % 7
  const diasMes = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate()
  const celdas = []
  for (let i = 0; i < inicioSemana; i++) celdas.push('<div class="cal-celda cal-vacia" aria-hidden="true"></div>')
  for (let d = 1; d <= diasMes; d++) {
    const f = iso(anio, mes, d)
    const evs = (porDia.get(f) || []).sort(ordenEventos)
    const chips = evs.slice(0, max).map(e => `
      <button type="button" class="cal-ev cal-c${e.color ?? 0}${e.auto ? ' cal-auto' : ''}" data-cal-ev="${esc(e.id)}" title="${esc((e.hora ? hhmm(e.hora) + ' · ' : '') + e.titulo + (e.curso ? ' · ' + e.curso : ''))}">
        ${e.hora ? `<b>${esc(hhmm(e.hora))}</b> ` : ''}${esc(e.titulo)}
      </button>`).join('')
    const puntos = evs.slice(0, 4).map(e => `<i class="cal-punto cal-c${e.color ?? 0}${e.auto ? ' cal-auto' : ''}"></i>`).join('')
    celdas.push(`
      <div class="cal-celda${f === hoy ? ' cal-hoy' : ''}${f === seleccionado ? ' cal-sel' : ''}${evs.length ? ' cal-con' : ''}${f < hoy ? ' cal-pasado' : ''}" data-cal-dia="${f}">
        <span class="cal-num">${d}</span>
        <div class="cal-evs">${chips}${evs.length > max ? `<span class="cal-mas">+${evs.length - max} más</span>` : ''}</div>
        <div class="cal-puntos" aria-hidden="true">${puntos}</div>
      </div>`)
  }
  while (celdas.length % 7) celdas.push('<div class="cal-celda cal-vacia" aria-hidden="true"></div>')
  return `
    <div class="cal-nav">
      <button type="button" class="btn btn-sm btn-ghost" data-cal-nav="-1" aria-label="Mes anterior"><i class="fa-solid fa-chevron-left"></i></button>
      <h3 class="cal-mes">${esc(nombreMes(anio, mes))}</h3>
      <button type="button" class="btn btn-sm btn-ghost" data-cal-nav="1" aria-label="Mes siguiente"><i class="fa-solid fa-chevron-right"></i></button>
      <button type="button" class="btn btn-sm btn-ghost cal-hoy-btn" data-cal-nav="hoy">Hoy</button>
    </div>
    <div class="cal-grilla" role="grid">
      ${DIAS.map(d => `<div class="cal-dsem">${d}</div>`).join('')}
      ${celdas.join('')}
    </div>`
}
