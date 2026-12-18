/* Starts Swagger UI on /api/docs and the admin Swagger page (no inline script: CSP allows 'self' only). */
(function () {
  var spec = document.body.getAttribute('data-spec');
  if (!spec || !window.SwaggerUIBundle) return;
  window.ui = window.SwaggerUIBundle({
    url: spec,
    dom_id: '#swagger-ui',
    deepLinking: true,
    persistAuthorization: true,
    displayRequestDuration: true,
    docExpansion: 'none',
    filter: true,
    tryItOutEnabled: false,
    defaultModelsExpandDepth: -1,
    presets: [window.SwaggerUIBundle.presets.apis, window.SwaggerUIStandalonePreset],
    plugins: [window.SwaggerUIBundle.plugins.DownloadUrl],
    layout: 'BaseLayout',
  });
})();
