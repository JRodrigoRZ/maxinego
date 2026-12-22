/* Imported by the existing Workbox service worker. Does not change caching. */
(() => {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  self.addEventListener('message', event => {
    if (event.data?.type === 'maxinego-tirce-push-trial-probe') event.ports[0]?.postMessage('tirce-push-trial-v1');
  });
  self.addEventListener('push', event => {
    let data;
    try { data = event.data?.json(); } catch { return; }
    if (!data || !['order', 'appointment', 'tirce-trial'].includes(data.kind) || !uuid.test(data.tenant) || !uuid.test(data.tag)) return;
    event.waitUntil(self.registration.showNotification(
      data.kind === 'tirce-trial' ? 'Prueba de aviso de Tirce' : data.kind === 'order' ? 'Nuevo pedido' : 'Nueva solicitud de cita', {
        body: data.kind === 'tirce-trial' ? 'Aviso ficticio. No hay un pedido ni una cita nuevos.' : 'Abrí el panel de MaxiNego para ver los detalles.',
        icon: '/icon-192.png', tag: 'panel-' + data.tag, renotify: false,
        data: { type: 'maxinego-panel', tenant: data.tenant },
      }
    ));
  });
  self.addEventListener('notificationclick', event => {
    const data = event.notification.data;
    if (data?.type !== 'maxinego-panel' || !uuid.test(data.tenant)) return;
    event.notification.close();
    const target = new URL('/#/admin/' + data.tenant, self.location.origin).href;
    event.waitUntil((async () => {
      const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const tab = tabs.find(client => client.url === target);
      if (tab) await tab.focus();
      else await self.clients.openWindow(target);
    })());
  });
})();
