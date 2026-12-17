export default function robots() {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/reservas-fabi'],
      },
    ],
    sitemap: 'https://www.silviafernandezpropiedades.com.ar/sitemap.xml',
    host: 'https://www.silviafernandezpropiedades.com.ar',
  }
}