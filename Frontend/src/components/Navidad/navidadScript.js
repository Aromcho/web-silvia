// Último día con decoración: 6 de enero (Reyes), hora de Argentina
export const NAVIDAD_HASTA = new Date('2027-01-07T00:00:00-03:00').getTime()

// Va en el <head> y corre antes de pintar, para que la página no aparezca primero sin adornos.
// Las páginas son estáticas: la fecha se mira en el navegador, así se apaga sola sin otro deploy.
export const NAVIDAD_SCRIPT = `try{if(Date.now()<${NAVIDAD_HASTA})document.documentElement.setAttribute('data-navidad','')}catch(e){}`
