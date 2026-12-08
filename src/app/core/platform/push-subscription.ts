/** Some WebKit hosts expose PushManager even when the device cannot read subscriptions yet. */
export async function currentPushSubscription(registration: ServiceWorkerRegistration | null): Promise<PushSubscription | null> {
  if (!registration || typeof Notification === 'undefined' || Notification.permission !== 'granted') return null;
  return registration.pushManager.getSubscription();
}
