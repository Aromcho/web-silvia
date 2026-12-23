'use client'
// Decoración navideña. Se prende sola con data-navidad en <html> (lo pone NAVIDAD_SCRIPT, en layout.js,
// solo hasta la fecha de abajo) y todo el diseño vive en Navidad.css.
//
// Para sacarla del código: revertir el commit de Navidad, o borrar esta carpeta, public/assets/navidad
// y las líneas marcadas con «Navidad» en app/layout.js y Hero.js. No toca ningún otro componente.
import { useEffect } from 'react'
import { NAVIDAD_HASTA } from './navidadScript'

// La guirnalda cuelga del menú fijo: al bajar se esconde para no tapar el contenido
export default function Navidad() {
  useEffect(() => {
    const root = document.documentElement
    if (Date.now() >= NAVIDAD_HASTA) return undefined
    // Si React vuelve a armar la página en el navegador, el atributo del <head> se pierde: se repone acá
    root.setAttribute('data-navidad', '')
    const onScroll = () => root.toggleAttribute('data-navidad-scroll', window.scrollY > 60)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      root.removeAttribute('data-navidad-scroll')
    }
  }, [])
  return null
}
