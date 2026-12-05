import { supabase } from './supabase.js?v=202612051300'
import { esc } from './utils.js?v=202612051300'

const $ = (id) => document.getElementById(id)
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const fechaEs = (iso) => {
  if (!iso) return '—'
  const [a, m, d] = String(iso).slice(0, 10).split('-').map(Number)
  return `${d} de ${MESES[m - 1]} del ${a}`
}

function ordenarCodigo(texto) {
  const limpio = String(texto || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const m = /^PMV(\d{2})([A-Z0-9]{4})([A-Z0-9]{4})$/.exec(limpio)
  return m ? `PMV-${m[1]}-${m[2]}-${m[3]}` : String(texto || '').trim().toUpperCase()
}

function mostrar(clase, html) {
  const caja = $('ver-res')
  caja.className = 'ver-res ' + clase
  caja.innerHTML = html
  caja.hidden = false
}

async function verificar(codigoEscrito) {
  const codigo = ordenarCodigo(codigoEscrito)
  $('ver-codigo').value = codigo
  if (codigo.length < 8) {
    mostrar('ver-aviso', '<i class="fa-solid fa-circle-info"></i><div>Escribe el código completo. Tiene esta forma: <strong>PMV-26-XXXX-XXXX</strong>.</div>')
    return
  }
  const boton = $('ver-btn')
  boton.disabled = true
  const { data, error } = await supabase.rpc('verificar_constancia', { p_codigo: codigo })
  boton.disabled = false

  if (error) {
    mostrar('ver-aviso', '<i class="fa-solid fa-triangle-exclamation"></i><div>No se pudo consultar en este momento. Intenta de nuevo en unos minutos.</div>')
    return
  }
  const c = Array.isArray(data) ? data[0] : data
  if (!c) {
    mostrar('ver-mal', `<i class="fa-solid fa-circle-xmark"></i><div><strong>No existe una constancia con el código ${esc(codigo)}.</strong>
      <span>Revisa que esté bien escrito. Si el código es correcto y no aparece, la constancia no fue emitida por el Aula Virtual PROMOVILIDAD.</span></div>`)
    return
  }
  mostrar('ver-ok', `<i class="fa-solid fa-circle-check"></i><div>
    <strong>Constancia válida</strong>
    <dl class="ver-datos">
      <div><dt>Otorgada a</dt><dd>${esc(c.nombre)}</dd></div>
      <div><dt>Curso</dt><dd>${esc(c.curso)}</dd></div>
      ${c.edicion ? `<div><dt>Edición</dt><dd>${esc(c.edicion)}</dd></div>` : ''}
      <div><dt>Duración</dt><dd>${esc(c.horas)} horas académicas</dd></div>
      <div><dt>Culminó el</dt><dd>${esc(fechaEs(c.fecha_culminacion))}</dd></div>
      <div><dt>Emitida el</dt><dd>${esc(fechaEs(c.fecha_emision))}</dd></div>
      <div><dt>Código</dt><dd>${esc(c.codigo)}</dd></div>
    </dl>
    <span>Compara estos datos con los de la constancia que recibiste: deben coincidir.</span></div>`)
}

$('ver-form').addEventListener('submit', (e) => { e.preventDefault(); verificar($('ver-codigo').value) })

const inicial = new URLSearchParams(location.search).get('codigo')
if (inicial) verificar(inicial)
else $('ver-codigo').focus()
