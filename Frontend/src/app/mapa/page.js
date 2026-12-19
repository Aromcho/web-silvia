import MapaPropiedades from '../../components/MapaPropiedades/MapaPropiedades'

export const metadata = {
  title: 'Mapa de propiedades | Silvia Fernández Propiedades',
  description:
    'Ubicá en el mapa casas, lotes, departamentos, complejos y alquileres temporarios en Mar Azul, Mar de las Pampas, Las Gaviotas y Villa Gesell, con precio y contacto directo.',
  alternates: { canonical: '/mapa' },
  openGraph: {
    title: 'Mapa de propiedades | Silvia Fernández Propiedades',
    description: 'Ubicá cada propiedad en Mar Azul, Mar de las Pampas y la zona.',
    url: 'https://www.silviafernandezpropiedades.com.ar/mapa',
    type: 'website',
  },
}

export default function MapaPage() {
  return <MapaPropiedades />
}
