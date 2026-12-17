/* MOS service mail push: no caching and no private message content. */
self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("push", event => {
 let data={}; try{data=event.data?.json()||{}}catch{}
 event.waitUntil(self.registration.showNotification("МОС – Сливен", {
  body:"Имате ново служебно писмо.",
  tag:typeof data.tag==="string"&&data.tag.startsWith("mos-mail-")?data.tag:"mos-mail",
  data:{url:"/?portal=mail"}
 }));
});
self.addEventListener("notificationclick", event => {
 event.notification.close();
 event.waitUntil(self.clients.openWindow(new URL("/?portal=mail", self.location.origin).href));
});
