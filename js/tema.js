(function () {
  var CLAVE = 'pmv_tema'
  var raiz = document.documentElement

  function guardado() {
    try { return localStorage.getItem(CLAVE) } catch (e) { return null }
  }
  function esOscuro() { return raiz.getAttribute('data-tema') === 'oscuro' }
  function aplicar(oscuro) {
    if (oscuro) raiz.setAttribute('data-tema', 'oscuro')
    else raiz.removeAttribute('data-tema')
  }

  function pintarBotones() {
    var oscuro = esOscuro()
    var texto = oscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'
    document.querySelectorAll('[data-tema-btn]').forEach(function (b) {
      b.setAttribute('aria-label', texto)
      b.setAttribute('title', texto)
      var icono = b.querySelector('i')
      if (icono) icono.className = oscuro ? 'fa-solid fa-sun' : 'fa-solid fa-moon'
      var etiqueta = b.querySelector('[data-tema-txt]')
      if (etiqueta) etiqueta.textContent = oscuro ? 'Modo claro' : 'Modo oscuro'
    })
  }

  aplicar(guardado() === 'oscuro')

  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-tema-btn]') : null
    if (!b) return
    var oscuro = !esOscuro()
    aplicar(oscuro)
    try { localStorage.setItem(CLAVE, oscuro ? 'oscuro' : 'claro') } catch (err) {   }
    pintarBotones()
  })
  document.addEventListener('DOMContentLoaded', pintarBotones)
})()
