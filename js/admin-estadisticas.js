import { supabase, getUsuario, getPerfil } from './supabase.js?v=202612101830'
import { esc, hoyLima, fmtDia } from './utils.js?v=202612101830'

const $ = (id) => document.getElementById(id)
const SIN_ED = '__sin__'
const CHART_JS = 'vendor/chartjs-4.6.2/chart.umd.min.js'
const NOTA_MIN = 12

const EST = { cursos: [], cursoId: '', datos: null, charts: [], cargando: 0 }

const ESTADOS = [
  { k: 'aprobado',    txt: 'Aprobados',     color: '--est-s1' },
  { k: 'desaprobado', txt: 'Desaprobados',  color: '--est-s2' },
  { k: 'no_culmino',  txt: 'No culminaron', color: '--est-s3' },
  { k: 'en_curso',    txt: 'En curso',      color: '--est-gris' },
]

const RANGOS = [
  { txt: 'Menos de 12', desde: 0,  hasta: 12 },
  { txt: '12 a 13,9',   desde: 12, hasta: 14 },
  { txt: '14 a 16,9',   desde: 14, hasta: 17 },
  { txt: '17 a 20',     desde: 17, hasta: 21 },
]

const pct = (n, d) => d ? Math.round(n / d * 100) : 0
const fmtNum = (n) => String(n).replace('.', ',')

async function init() {
  const usuario = await getUsuario()
  if (!usuario) return
  const perfil = await getPerfil(usuario.id)
  if (!perfil?.es_admin && !perfil?.es_profesor) return

  $('est-curso').addEventListener('change', () => { EST.cursoId = $('est-curso').value; $('est-edicion').value = ''; cargar() })
  $('est-edicion').addEventListener('change', render)
  document.addEventListener('admin:tab', (e) => { if (e.detail === 'estadisticas') abrir() })

  new MutationObserver(() => { if (EST.datos && $('panel-estadisticas').classList.contains('active')) render() })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] })
}

async function abrir() {
  if (!EST.cursos.length) {
    const { data, error } = await supabase.from('courses').select('id, titulo, orden, archivado').order('orden').order('created_at')
    if (error) { $('est-cuerpo').innerHTML = `<div class="empty-state">Error: ${esc(error.message)}</div>`; return }
    EST.cursos = data || []
    $('est-curso').innerHTML = EST.cursos.length
      ? EST.cursos.map(c => `<option value="${esc(c.id)}">${esc(c.titulo)}${c.archivado ? ' (archivado)' : ''}</option>`).join('')
      : '<option value="">No hay cursos</option>'
    EST.cursoId = $('est-curso').value
  }
  await cargar()
}

function cargarChartJs() {
  if (window.Chart) return Promise.resolve()
  return new Promise((ok, mal) => {
    const s = document.createElement('script')
    s.src = CHART_JS
    s.onload = ok
    s.onerror = () => mal(new Error('No se pudo cargar la librería de gráficos.'))
    document.head.appendChild(s)
  })
}

async function cargar() {
  const courseId = EST.cursoId
  const cuerpo = $('est-cuerpo')
  if (!courseId) { cuerpo.innerHTML = '<div class="empty-state">Crea un curso primero</div>'; return }
  const turno = ++EST.cargando

  if (EST.datos) cuerpo.classList.add('est-recargando')
  else cuerpo.innerHTML = '<div class="loading"><i class="fa-solid fa-spinner fa-spin"></i> Calculando estadísticas...</div>'

  try {
    await supabase.rpc('admin_finalizar_quizzes_vencidos')
    const [seg, mats, eds, hist, perfs] = await Promise.all([
      supabase.rpc('admin_seguimiento', { p_course_id: courseId }),
      supabase.from('enrollments').select('user_id, edicion_id').eq('course_id', courseId),
      supabase.from('ediciones').select('id, nombre, inicio, cierre, cerrada').eq('course_id', courseId).order('inicio'),
      supabase.from('historial_intentos')
        .select('user_id, intento, edicion_id, edicion_nombre, resultado, promedio, quizzes_rendidos, total_quizzes')
        .eq('course_id', courseId),
      supabase.from('profiles').select('id, es_admin, es_profesor').or('es_admin.eq.true,es_profesor.eq.true'),
      cargarChartJs(),
    ])
    const err = seg.error || mats.error || eds.error || hist.error || perfs.error
    if (err) throw err
    if (turno !== EST.cargando) return
    EST.datos = armarDatos(seg.data || [], mats.data || [], eds.data || [], hist.data || [], perfs.data || [])
    llenarFiltroEdicion()
    render()
  } catch (e) {
    if (turno !== EST.cargando) return
    EST.datos = null
    cuerpo.innerHTML = `<div class="empty-state">Error: ${esc(e.message || String(e))}</div>`
  } finally {
    cuerpo.classList.remove('est-recargando')
  }
}

function armarDatos(filas, mats, eds, hist, staff) {
  const hoy = hoyLima()
  const excluir = new Set(staff.map(p => p.id))
  const edPor = new Map(eds.map(e => [e.id, e]))
  const edDe = new Map(mats.map(m => [m.user_id, m.edicion_id || SIN_ED]))
  const cerrada = (edId) => { const e = edPor.get(edId); return !!e && (e.cerrada || hoy > e.cierre) }
  const totalQuizzes = filas.find(f => f.total_quizzes)?.total_quizzes || 0

  const actuales = []
  for (const f of filas) {
    if (excluir.has(f.alumno_id)) continue
    const edId = edDe.get(f.alumno_id) || SIN_ED
    let estado = f.resultado
    if (estado === 'falta_trabajo') estado = 'en_curso'
    if (estado === 'en_curso' && cerrada(edId)) estado = 'no_culmino'
    if (!ESTADOS.some(s => s.k === estado)) estado = 'en_curso'
    const rindioTodo = f.total_quizzes > 0 && f.quizzes_rendidos >= f.total_quizzes
    const nota = f.total_quizzes > 0 && (rindioTodo || f.resultado === 'aprobado') && f.promedio != null ? Number(f.promedio) : null
    actuales.push({ user: f.alumno_id, edId, estado, nota })
  }

  const previas = new Map()
  for (const h of hist) {
    if (excluir.has(h.user_id)) continue
    const edId = h.edicion_id || SIN_ED
    if (edDe.get(h.user_id) === edId) continue
    const k = h.user_id + '|' + edId
    if (!previas.has(k) || previas.get(k).intento < h.intento) previas.set(k, h)
  }
  const anteriores = [...previas.values()].map(h => ({
    user: h.user_id,
    edId: h.edicion_id || SIN_ED,
    estado: h.resultado === 'desaprobado' ? 'desaprobado' : 'no_culmino',
    nota: h.total_quizzes > 0 && h.quizzes_rendidos >= h.total_quizzes && h.promedio != null ? Number(h.promedio) : null,
    nombreEd: h.edicion_nombre,
  }))

  const conGente = new Set([...actuales, ...anteriores].map(p => p.edId))
  const ediciones = eds
    .filter(e => e.inicio <= hoy || conGente.has(e.id))
    .map(e => ({ id: e.id, nombre: e.nombre, inicio: e.inicio, cierre: e.cierre, cerrada: cerrada(e.id), enCurso: e.inicio <= hoy && !cerrada(e.id) }))

  for (const p of anteriores) {
    if (p.edId !== SIN_ED && !edPor.has(p.edId) && !ediciones.some(e => e.id === p.edId))
      ediciones.unshift({ id: p.edId, nombre: p.nombreEd || 'Edición eliminada', inicio: '', cierre: '', cerrada: true, enCurso: false })
  }
  if (conGente.has(SIN_ED)) ediciones.push({ id: SIN_ED, nombre: 'Sin edición', inicio: '', cierre: '', cerrada: false, enCurso: false, sin: true })

  return { actuales, participaciones: [...actuales, ...anteriores], ediciones, totalQuizzes }
}

function llenarFiltroEdicion() {
  const sel = $('est-edicion')
  const antes = sel.value
  const eds = [...EST.datos.ediciones].reverse()
  sel.innerHTML = '<option value="">Todas las ediciones</option>' +
    eds.map(e => `<option value="${esc(e.id)}">${e.sin ? 'Sin edición' : 'Edición ' + esc(e.nombre)}</option>`).join('')
  sel.hidden = !eds.length
  sel.value = [...sel.options].some(o => o.value === antes) ? antes : ''
}

function contar(lista) {
  const c = { total: lista.length, aprobado: 0, desaprobado: 0, no_culmino: 0, en_curso: 0 }
  for (const p of lista) c[p.estado]++
  c.pct = pct(c.aprobado, c.total)
  return c
}

function render() {
  const d = EST.datos
  if (!d) return
  EST.charts.forEach(ch => ch.destroy())
  EST.charts = []
  const edSel = $('est-edicion').value
  const ed = d.ediciones.find(e => e.id === edSel)
  const lista = edSel ? d.participaciones.filter(p => p.edId === edSel) : d.actuales
  const c = contar(lista)
  const cuerpo = $('est-cuerpo')

  if (!d.participaciones.length) {
    cuerpo.innerHTML = '<div class="empty-state"><i class="fa-solid fa-chart-column"></i>Nadie se ha matriculado en este curso todavía</div>'
    return
  }

  const alcance = edSel
    ? `Edición ${esc(ed?.nombre || '')}${ed?.inicio ? ` · del ${fmtDia(ed.inicio)} al ${fmtDia(ed.cierre)}` : ''}${ed?.enCurso ? ' · <strong>en curso</strong>: las cifras aún cambian' : ''}`
    : 'Todas las ediciones: cada alumno se cuenta una vez, con su situación actual'

  const tiles = [
    { n: c.total,       l: 'Matriculados' },
    { n: c.en_curso,    l: 'En curso', t: 'Avanzando, o esperando la revisión del trabajo final' },
    { n: c.aprobado,    l: 'Aprobados' },
    { n: c.desaprobado, l: 'Desaprobados', t: 'Terminaron con promedio menor a 12' },
    { n: c.no_culmino,  l: 'No culminaron', t: 'La edición cerró sin que terminaran' },
    { n: c.pct + ' %',  l: 'Aprobación', t: 'Aprobados del total de matriculados' },
  ]

  cuerpo.innerHTML = `
    <p class="est-alcance">${alcance}</p>
    <div class="est-kpis">
      ${tiles.map(t => `<div class="est-kpi"${t.t ? ` title="${esc(t.t)}"` : ''}><div class="est-kpi-n">${esc(String(t.n))}</div><div class="est-kpi-l">${esc(t.l)}</div></div>`).join('')}
    </div>
    <div class="est-grid">
      <section class="est-card" id="est-card-notas"></section>
      <section class="est-card" id="est-card-ed"></section>
    </div>`

  renderNotas(lista, d)
  renderEdiciones(d, edSel)
}

function renderNotas(lista, d) {
  const card = $('est-card-notas')
  const conNota = lista.filter(p => p.nota != null)
  const cab = `<h3 class="est-tit">Notas finales</h3>`
  if (!d.totalQuizzes) { card.innerHTML = cab + '<p class="est-vacio">Este curso no tiene exámenes.</p>'; return }
  if (!conNota.length) { card.innerHTML = cab + '<p class="est-vacio">Todavía nadie rindió todos los exámenes.</p>'; return }

  const cuenta = RANGOS.map(r => conNota.filter(p => p.nota >= r.desde && p.nota < r.hasta).length)
  const prom = Math.round(conNota.reduce((s, p) => s + p.nota, 0) / conNota.length * 10) / 10
  card.innerHTML = `${cab}
    <p class="est-sub">${conNota.length} alumno${conNota.length === 1 ? '' : 's'} con todos los exámenes rendidos · promedio ${fmtNum(prom)} · se aprueba con ${NOTA_MIN}</p>
    <div class="est-lienzo est-lienzo-notas"><canvas role="img" aria-label="Cantidad de alumnos por rango de nota final: ${RANGOS.map((r, i) => `${r.txt}: ${cuenta[i]}`).join(', ')}"></canvas></div>
    <details class="est-tabla-det"><summary>Ver como tabla</summary>
      <table class="est-tabla"><thead><tr><th>Nota final</th><th>Alumnos</th><th>%</th></tr></thead>
      <tbody>${RANGOS.map((r, i) => `<tr><td>${esc(r.txt)}</td><td>${cuenta[i]}</td><td>${pct(cuenta[i], conNota.length)} %</td></tr>`).join('')}</tbody></table>
    </details>`

  const k = colores()
  EST.charts.push(new window.Chart(card.querySelector('canvas'), {
    type: 'bar',
    data: {
      labels: RANGOS.map(r => r.txt),
      datasets: [{
        data: cuenta,
        backgroundColor: k.s1, hoverBackgroundColor: k.s1Hover,
        borderRadius: { topLeft: 4, topRight: 4 }, borderSkipped: 'start',
        maxBarThickness: 24, categoryPercentage: 0.9,
      }],
    },
    options: opcionesBase(k, {
      plugins: {
        tooltip: { callbacks: {
          title: (it) => 'Nota final: ' + it[0].label,
          label: (it) => `${it.raw} alumno${it.raw === 1 ? '' : 's'} (${pct(it.raw, conNota.length)} %)`,
        } },
      },
      scales: {
        x: { grid: { display: false }, border: { color: k.grid }, ticks: { color: k.texto2 } },
        y: { beginAtZero: true, grid: { color: k.grid }, border: { display: false },
             ticks: { color: k.texto2, precision: 0 }, grace: '12%' },
      },
    }),
    plugins: [etiquetaPunta(k, 'v')],
  }))
}

function renderEdiciones(d, edSel) {
  const card = $('est-card-ed')
  const eds = d.ediciones
  const cab = `<h3 class="est-tit">Comparación entre ediciones</h3>`
  if (!eds.length) { card.innerHTML = cab + '<p class="est-vacio">Este curso no tiene ediciones que ya hayan empezado.</p>'; return }

  const filas = eds.map(e => ({ ...e, c: contar(d.participaciones.filter(p => p.edId === e.id)) }))
  const nombre = (e) => e.sin ? 'Sin edición' : e.nombre
  card.innerHTML = `${cab}
    <p class="est-sub">Alumnos de cada edición según cómo terminaron. Quien jaló o no culminó y pasó a otra edición cuenta en las dos.</p>
    <div class="est-lienzo" style="height:${Math.max(140, filas.length * 44 + 70)}px"><canvas role="img" aria-label="Resultados por edición"></canvas></div>
    <div class="est-tabla-scroll">
    <table class="est-tabla est-tabla-ed"><thead><tr>
      <th>Edición</th><th>Matric.</th><th>En curso</th><th>Aprob.</th><th>Desaprob.</th><th>No culm.</th><th>Aprobación</th>
    </tr></thead><tbody>
    ${filas.map(f => `<tr${f.id === edSel ? ' class="est-fila-sel"' : ''}>
      <td><strong>${esc(nombre(f))}</strong>${f.enCurso ? ' <span class="est-chip">en curso</span>' : ''}${f.inicio ? `<div class="est-fechas">${fmtDia(f.inicio)} – ${fmtDia(f.cierre)}</div>` : ''}</td>
      <td>${f.c.total}</td><td>${f.c.en_curso}</td><td>${f.c.aprobado}</td><td>${f.c.desaprobado}</td><td>${f.c.no_culmino}</td>
      <td><strong>${f.c.pct} %</strong></td></tr>`).join('')}
    </tbody></table></div>`

  const k = colores()

  const tenue = (col, i) => edSel && filas[i].id !== edSel ? col + '55' : col

  const ultimo = filas.map(f => { let u = -1; ESTADOS.forEach((s, j) => { if (f.c[s.k]) u = j }); return u })
  EST.charts.push(new window.Chart(card.querySelector('canvas'), {
    type: 'bar',
    data: {
      labels: filas.map(nombre),
      datasets: ESTADOS.map((s, j) => ({
        label: s.txt,
        data: filas.map(f => f.c[s.k]),
        backgroundColor: filas.map((_, i) => tenue(k[s.color], i)),
        borderColor: k.superficie, borderWidth: { right: 2 },
        borderRadius: (ctx) => ultimo[ctx.dataIndex] === j ? { topRight: 4, bottomRight: 4 } : 0,
        borderSkipped: false,
        maxBarThickness: 24, categoryPercentage: 0.8,
      })),
    },
    options: opcionesBase(k, {
      indexAxis: 'y',
      plugins: {
        legend: { display: true, position: 'top', align: 'start',
          labels: { color: k.texto, boxWidth: 12, boxHeight: 12, useBorderRadius: true, borderRadius: 3, padding: 14, font: { size: 12 },

            generateLabels: (chart) => window.Chart.defaults.plugins.legend.labels.generateLabels(chart)
              .map((l, j) => ({ ...l, fillStyle: k[ESTADOS[j].color], strokeStyle: k[ESTADOS[j].color], lineWidth: 0 })) } },
        tooltip: { callbacks: {
          title: (it) => 'Edición ' + it[0].label,
          label: (it) => ` ${it.dataset.label}: ${it.raw}`,
          footer: (it) => { const f = filas[it[0].dataIndex]; return `${f.c.total} matriculados · ${f.c.pct} % de aprobación` },
        } },
      },
      scales: {
        x: { stacked: true, beginAtZero: true, grid: { color: k.grid }, border: { display: false },
             ticks: { color: k.texto2, precision: 0 }, grace: '10%' },
        y: { stacked: true, grid: { display: false }, border: { color: k.grid }, ticks: { color: k.texto, font: { size: 12 } } },
      },
    }),
    plugins: [etiquetaPunta(k, 'h')],
  }))
}

function colores() {
  const cs = getComputedStyle($('panel-estadisticas'))
  const v = (n) => cs.getPropertyValue(n).trim()
  return {
    '--est-s1': v('--est-s1'), '--est-s2': v('--est-s2'), '--est-s3': v('--est-s3'), '--est-gris': v('--est-gris'),
    s1: v('--est-s1'), s1Hover: v('--est-s1-hover'),
    superficie: v('--surface') || '#ffffff', grid: v('--border'), texto: v('--text'), texto2: v('--gray-500'),
    fuente: getComputedStyle(document.body).fontFamily,
  }
}

function opcionesBase(k, extra) {
  const base = {
    responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
    layout: { padding: { top: 4, right: 8 } },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: k.superficie, titleColor: k.texto2, bodyColor: k.texto, footerColor: k.texto2,
        borderColor: k.grid, borderWidth: 1, padding: 10, cornerRadius: 8, boxPadding: 4,
        titleFont: { weight: '500', family: k.fuente }, bodyFont: { weight: '600', family: k.fuente },
        footerFont: { weight: '400', family: k.fuente }, displayColors: true,
      },
    },
  }
  window.Chart.defaults.font.family = k.fuente
  return mezclar(base, extra)
}

function mezclar(a, b) {
  for (const [kk, v] of Object.entries(b)) {
    a[kk] = v && typeof v === 'object' && !Array.isArray(v) && a[kk] && typeof a[kk] === 'object' ? mezclar({ ...a[kk] }, v) : v
  }
  return a
}

function etiquetaPunta(k, dir) {
  return {
    id: 'etiquetaPunta',
    afterDatasetsDraw(chart) {
      const ctx = chart.ctx
      ctx.save()
      ctx.font = `600 12px ${k.fuente}`
      ctx.fillStyle = k.texto
      if (dir === 'v') {
        ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'
        chart.getDatasetMeta(0).data.forEach((bar, i) => {
          const v = chart.data.datasets[0].data[i]
          ctx.fillText(String(v), bar.x, bar.y - 4)
        })
      } else {
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle'

        const vis = chart.data.datasets.map((_, j) => j).filter(j => chart.isDatasetVisible(j))
        chart.data.labels.forEach((_, i) => {
          const t = vis.reduce((s, j) => s + (chart.data.datasets[j].data[i] || 0), 0)
          const x = Math.max(chart.scales.x.getPixelForValue(0), ...vis.map(j => chart.getDatasetMeta(j).data[i]?.x ?? 0))
          const y = chart.getDatasetMeta(0).data[i]?.y
          if (y != null) ctx.fillText(String(t), x + 6, y)
        })
      }
      ctx.restore()
    },
  }
}

init()
