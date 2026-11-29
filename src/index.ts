import { definePlugin, multiline, type PluginContext, secret, url } from '@newses/plugin-api';
import { z } from 'zod';
import {
  GITHUB_EVENT_TYPE,
  payloadOf,
  type RequestSettings,
  requestOf,
  statusText,
  TEMPLATE_FIELDS,
  unknownPlaceholders,
} from './request.js';

/** Changes within this many seconds of the first make one call. */
export const DEBOUNCE_SECONDS = 120;

const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
/** Headers the webhook sets itself, or that the request's framing owns. */
const RESERVED_HEADERS = new Set([
  'authorization',
  'connection',
  'content-length',
  'content-type',
  'host',
  'transfer-encoding',
  'x-newses-event',
  'x-newses-signature',
]);

/** The template's placeholders, as the settings name them. */
const PLACEHOLDERS = TEMPLATE_FIELDS.map((field) => `{{${field}}}`).join(', ');

/** Each user's webhook. Issues are message keys, shown in the language of whoever saves. */
export const userSettings = z
  .object({
    url: url({ secret: true }),
    format: z.enum(['json', 'buildHook', 'github']).default('json'),
    method: z.enum(['POST', 'PUT']).default('POST'),
    authorization: secret().optional(),
    headerName: z
      .string()
      .max(100)
      .regex(HEADER_NAME, 'text.headerName')
      .refine((name) => !RESERVED_HEADERS.has(name.toLowerCase()), 'text.reservedHeader')
      .optional(),
    headerValue: secret().optional(),
    template: multiline()
      .refine((template) => unknownPlaceholders(template).length === 0, {
        message: 'text.placeholders',
        params: { placeholders: PLACEHOLDERS },
      })
      .optional(),
    signingKey: secret().optional(),
  })
  .refine((settings) => !settings.headerValue || settings.headerName, {
    message: 'text.headerValueNeedsName',
    path: ['headerName'],
  });

/** Calls `settings.url` with the payload; returns the response, its body discarded. */
async function call(
  fetch: typeof globalThis.fetch,
  settings: RequestSettings,
  payload: Parameters<typeof requestOf>[1],
  signal: AbortSignal,
): Promise<Response> {
  const response = await fetch(settings.url, { ...requestOf(settings, payload), signal });
  await response.body?.cancel();
  return response;
}

/** Why a response is not a success, for the user's settings, in their language. */
const failureOf = (response: Response, message: PluginContext['message']) =>
  response.status >= 300 && response.status < 400
    ? message('text.redirect', { status: statusText(response) })
    : statusText(response);

/**
 * Calls a user's webhook when their published feed changes, 2 minutes after the first change,
 * with every change since: to rebuild a site that reads the feed, for example. A call answered
 * other than 2xx fails and is retried.
 */
export default definePlugin({
  id: 'webhook',
  // Keep in step with package.json; a test checks they match.
  version: '0.2.0',
  apiVersion: '^0.1.4',
  scopes: ['user'],
  hosts: ['api.github.com', 'api.netlify.com', 'api.cloudflare.com'],
  settings: { user: userSettings },
  messages: {
    en: {
      name: 'Webhook',
      description:
        'Calls an address of yours, on a host an admin approved, when your published feed changes: with the feed’s address and the titles and links of the articles that joined or left it, never their content.',
      'settings.url': 'Address',
      'settings.url.hint':
        'Called 2 minutes after your published feed changes. Stored as a secret, as build hook addresses hold tokens.',
      'settings.format': 'Format',
      'settings.format.hint': 'What the call sends, unless a body template replaces it.',
      'settings.format.option.json': 'Newses JSON: the feed and the articles that changed',
      'settings.format.option.buildHook':
        'Build hook: an empty JSON object (Netlify, Cloudflare Pages, AWS Amplify)',
      'settings.format.option.github': `GitHub repository_dispatch (${GITHUB_EVENT_TYPE})`,
      'settings.method': 'Method',
      'settings.authorization': 'Authorization header',
      'settings.authorization.hint': 'Sent as is, such as Bearer and a token; stored as a secret.',
      'settings.headerName': 'Another header',
      'settings.headerName.hint': 'The name of a header to send, such as X-Api-Key.',
      'settings.headerValue': 'Its value',
      'settings.headerValue.hint': 'Stored as a secret.',
      'settings.template': 'Body template',
      'settings.template.hint': `Replaces the body. ${PLACEHOLDERS} become their values as JSON.`,
      'settings.signingKey': 'Signing key',
      'settings.signingKey.hint':
        'Signs each call: X-Newses-Signature is sha256= and the HMAC-SHA256 of the body, in hex.',
      'text.noWebhook': 'No webhook is set up',
      'text.redirect': '{status}: redirects are not followed, so use the address it redirects to',
      'text.headerName': 'a header name, such as X-Api-Key',
      'text.reservedHeader': 'a header the webhook sets',
      'text.placeholders': 'placeholders are {placeholders}',
      'text.headerValueNeedsName': 'a header value needs a header name',
    },
    de: {
      name: 'Webhook',
      description:
        'Ruft eine Adresse von dir auf, auf einem Host, den die Administration freigegeben hat, wenn sich dein veröffentlichter Feed ändert: mit der Adresse des Feeds und den Titeln und Links der Artikel, die hinzukamen oder ihn verließen, nie mit ihrem Inhalt.',
      'settings.url': 'Adresse',
      'settings.url.hint':
        'Wird 2 Minuten nach einer Änderung deines veröffentlichten Feeds aufgerufen. Als Geheimnis gespeichert, da Build-Hook-Adressen Tokens enthalten.',
      'settings.format': 'Format',
      'settings.format.hint':
        'Was der Aufruf sendet, sofern keine Vorlage für den Inhalt es ersetzt.',
      'settings.format.option.json': 'Newses-JSON: der Feed und die geänderten Artikel',
      'settings.format.option.buildHook':
        'Build-Hook: ein leeres JSON-Objekt (Netlify, Cloudflare Pages, AWS Amplify)',
      'settings.format.option.github': `GitHub repository_dispatch (${GITHUB_EVENT_TYPE})`,
      'settings.method': 'Methode',
      'settings.authorization': 'Authorization-Header',
      'settings.authorization.hint':
        'Wird unverändert gesendet, etwa Bearer und ein Token; als Geheimnis gespeichert.',
      'settings.headerName': 'Weiterer Header',
      'settings.headerName.hint': 'Der Name eines Headers, der gesendet wird, etwa X-Api-Key.',
      'settings.headerValue': 'Sein Wert',
      'settings.headerValue.hint': 'Als Geheimnis gespeichert.',
      'settings.template': 'Vorlage für den Inhalt',
      'settings.template.hint': `Ersetzt den Inhalt. ${PLACEHOLDERS} werden zu ihren Werten als JSON.`,
      'settings.signingKey': 'Signaturschlüssel',
      'settings.signingKey.hint':
        'Signiert jeden Aufruf: X-Newses-Signature ist sha256= und der HMAC-SHA256 des Inhalts, hexadezimal.',
      'text.noWebhook': 'Es ist kein Webhook eingerichtet',
      'text.redirect':
        '{status}: Weiterleitungen werden nicht verfolgt, verwende also die Adresse, auf die weitergeleitet wird',
      'text.headerName': 'ein Header-Name, etwa X-Api-Key',
      'text.reservedHeader': 'ein Header, den der Webhook selbst setzt',
      'text.placeholders': 'Platzhalter sind {placeholders}',
      'text.headerValueNeedsName': 'ein Header-Wert braucht einen Header-Namen',
    },
    es: {
      name: 'Webhook',
      description:
        'Llama a una dirección tuya, en un host aprobado por un administrador, cuando cambia tu fuente publicada: con la dirección de la fuente y los títulos y enlaces de los artículos que entraron o salieron de ella, nunca su contenido.',
      'settings.url': 'Dirección',
      'settings.url.hint':
        'Se llama 2 minutos después de que cambie tu fuente publicada. Se guarda como secreto, ya que las direcciones de los build hooks contienen tokens.',
      'settings.format': 'Formato',
      'settings.format.hint':
        'Lo que envía la llamada, salvo que una plantilla del cuerpo lo reemplace.',
      'settings.format.option.json': 'JSON de Newses: la fuente y los artículos que cambiaron',
      'settings.format.option.buildHook':
        'Build hook: un objeto JSON vacío (Netlify, Cloudflare Pages, AWS Amplify)',
      'settings.format.option.github': `GitHub repository_dispatch (${GITHUB_EVENT_TYPE})`,
      'settings.method': 'Método',
      'settings.authorization': 'Encabezado Authorization',
      'settings.authorization.hint':
        'Se envía tal cual, como Bearer y un token; se guarda como secreto.',
      'settings.headerName': 'Otro encabezado',
      'settings.headerName.hint': 'El nombre de un encabezado que enviar, como X-Api-Key.',
      'settings.headerValue': 'Su valor',
      'settings.headerValue.hint': 'Se guarda como secreto.',
      'settings.template': 'Plantilla del cuerpo',
      'settings.template.hint': `Reemplaza el cuerpo. ${PLACEHOLDERS} se convierten en sus valores en JSON.`,
      'settings.signingKey': 'Clave de firma',
      'settings.signingKey.hint':
        'Firma cada llamada: X-Newses-Signature es sha256= y el HMAC-SHA256 del cuerpo, en hexadecimal.',
      'text.noWebhook': 'No hay ningún webhook configurado',
      'text.redirect':
        '{status}: las redirecciones no se siguen, así que usa la dirección a la que redirige',
      'text.headerName': 'un nombre de encabezado, como X-Api-Key',
      'text.reservedHeader': 'un encabezado que pone el propio webhook',
      'text.placeholders': 'los marcadores son {placeholders}',
      'text.headerValueNeedsName': 'un valor de encabezado necesita un nombre de encabezado',
    },
    it: {
      name: 'Webhook',
      description:
        "Chiama un tuo indirizzo, su un host approvato da un amministratore, quando il tuo feed pubblicato cambia: con l'indirizzo del feed e i titoli e i link degli articoli entrati o usciti, mai il loro contenuto.",
      'settings.url': 'Indirizzo',
      'settings.url.hint':
        'Chiamato 2 minuti dopo che il tuo feed pubblicato cambia. Salvato come segreto, perché gli indirizzi dei build hook contengono token.',
      'settings.format': 'Formato',
      'settings.format.hint':
        'Ciò che invia la chiamata, a meno che un modello del corpo non lo sostituisca.',
      'settings.format.option.json': 'JSON di Newses: il feed e gli articoli cambiati',
      'settings.format.option.buildHook':
        'Build hook: un oggetto JSON vuoto (Netlify, Cloudflare Pages, AWS Amplify)',
      'settings.format.option.github': `GitHub repository_dispatch (${GITHUB_EVENT_TYPE})`,
      'settings.method': 'Metodo',
      'settings.authorization': 'Header Authorization',
      'settings.authorization.hint':
        "Inviato così com'è, ad esempio Bearer e un token; salvato come segreto.",
      'settings.headerName': 'Un altro header',
      'settings.headerName.hint': 'Il nome di un header da inviare, ad esempio X-Api-Key.',
      'settings.headerValue': 'Il suo valore',
      'settings.headerValue.hint': 'Salvato come segreto.',
      'settings.template': 'Modello del corpo',
      'settings.template.hint': `Sostituisce il corpo. ${PLACEHOLDERS} diventano i loro valori in JSON.`,
      'settings.signingKey': 'Chiave di firma',
      'settings.signingKey.hint':
        "Firma ogni chiamata: X-Newses-Signature è sha256= e l'HMAC-SHA256 del corpo, in esadecimale.",
      'text.noWebhook': 'Nessun webhook configurato',
      'text.redirect':
        "{status}: i reindirizzamenti non vengono seguiti, quindi usa l'indirizzo a cui reindirizza",
      'text.headerName': 'un nome di header, ad esempio X-Api-Key',
      'text.reservedHeader': 'un header che il webhook imposta da sé',
      'text.placeholders': 'i segnaposto sono {placeholders}',
      'text.headerValueNeedsName': 'un valore di header richiede un nome di header',
    },
  },
  hooks: {
    'published.changed': {
      debounceSeconds: DEBOUNCE_SECONDS,
      async run(event, context) {
        const settings = context.userSettings;
        if (!settings) return;
        const response = await call(
          context.fetch,
          settings,
          payloadOf(event, new Date()),
          context.signal,
        );
        if (!response.ok) throw new Error(failureOf(response, context.message));
      },
    },
    test: {
      async run(context) {
        const settings = context.userSettings;
        if (!settings) return { ok: false, message: context.message('text.noWebhook') };
        const response = await call(
          context.fetch,
          settings,
          { event: 'test', feedUrl: null, entries: [], sentAt: new Date().toISOString() },
          context.signal,
        );
        return {
          ok: response.ok,
          message: response.ok ? statusText(response) : failureOf(response, context.message),
        };
      },
    },
  },
});
