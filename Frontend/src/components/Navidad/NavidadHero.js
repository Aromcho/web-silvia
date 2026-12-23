// Luces y adornos colgados arriba del hero del home. Sin data-navidad no se muestra ni descarga nada.
export default function NavidadHero() {
  return (
    <div className="navidad-hero" aria-hidden="true">
      <span className="navidad-colgante navidad-colgante--roja" />
      <span className="navidad-colgante navidad-colgante--dorada" />
      <span className="navidad-colgante navidad-colgante--estrella" />
      <span className="navidad-colgante navidad-colgante--verde" />
    </div>
  )
}
