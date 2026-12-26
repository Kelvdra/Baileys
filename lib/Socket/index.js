import { DEFAULT_CONNECTION_CONFIG } from '../Defaults/index.js';
import { makeCommunitiesSocket } from './communities.js';
import { prepareModernMessageContent } from '../Utils/modern-messages.js';
import { makeNewsletterStatusFetcher, makeNewsletterStatusReactionSender, makeNewsletterStatusRevokeSender, makeNewsletterStatusSender, makeNewsletterStatusUpdatesFetcher } from '../Utils/newsletter-status.js';
import { makeHumanizer } from '../Utils/humanizer.js';
import { makeJidResolver } from '../Utils/jid-resolver.js';
import { makeCustomPresence } from '../Utils/custom-presence.js';
import { makeSendImageHd } from '../Utils/mmg.js';
import { makeZapoExtras } from '../Utils/zapo-extras.js';
// export the last socket layer
const makeWASocket = (config) => {
    const newConfig = {
        ...DEFAULT_CONNECTION_CONFIG,
        ...config
    };
    const sock = makeCommunitiesSocket(newConfig);
    // Ditambahkan dari @kelvdra/baileys: pre-process konten "modern" (newsletterStatus, question,
    // statusAudience, addYours, dll) sebelum masuk ke sendMessage yang sudah ada.
    // Konten lama (text/image/video/dst biasa) tetap lewat apa adanya, jadi tidak mengubah perilaku sendMessage lama.
    const sendMessage = sock.sendMessage.bind(sock);
    sock.sendMessage = (jid, content, options = {}) => sendMessage(jid, prepareModernMessageContent(content), options);
    // Resolver LID -> JID (sock.getRealJid). Aktif default; matikan dengan { jidResolver: false }.
    if (newConfig.jidResolver !== false) {
        makeJidResolver(sock, typeof newConfig.jidResolver === 'object' ? newConfig.jidResolver : {});
    }
    // Custom Presence: sock.sendCustomPresence / sock.stopPresence, dan sock.sendPresenceUpdate(type, jid, options) dengan argumen ketiga opsional.
    // Tanpa argumen ketiga perilakunya sama persis dengan sebelumnya.
    const presence = makeCustomPresence(sock, newConfig.customPresence);
    sock.sendCustomPresence = presence.sendCustomPresence;
    sock.stopPresence = presence.stopPresence;
    sock.sendPresenceUpdate = (type, toJid, options) => options && toJid && type !== 'available' && type !== 'unavailable'
        ? presence.sendCustomPresence(toJid, typeof options === 'object' ? { type, ...options } : { type })
        : presence.basePresenceUpdate(type, toJid);
    // Anti-sequence: jitter delay + presence composing. Opt-in: { humanize: true } atau { humanize: { minDelay, maxDelay } }.
    // Dipasang paling luar supaya membungkus sendMessage hasil prepareModernMessageContent di atas.
    makeHumanizer(sock, newConfig.humanize);
    // MMG High-Res: sock.sendImageHd(jid, image, content?, options?) memakai sock.sendMessage final (termasuk humanizer).
    sock.sendImageHd = makeSendImageHd(sock, newConfig.imageHd);
    // Ditambahkan dari @kelvdra/baileys: fitur status newsletter/channel (posting status ke Channel WhatsApp).
    sock.sendNewsletterStatus = makeNewsletterStatusSender(sock, newConfig);
    sock.sendNewsletterStatusReaction = makeNewsletterStatusReactionSender(sock);
    sock.revokeNewsletterStatus = makeNewsletterStatusRevokeSender(sock);
    sock.getNewsletterStatuses = makeNewsletterStatusFetcher(sock);
    sock.getNewsletterStatusUpdates = makeNewsletterStatusUpdatesFetcher(sock);
    // Diadaptasi dari konsep zapo-js (MIT): MEX group/community, reachout timelock, message capping, member link mode.
    Object.assign(sock, makeZapoExtras(sock));
    // the socket layers copy each other with `...sock`, which turns getters into the
    // value they had when the socket was created; define the live ones on the final object
    const { creds } = sock.authState;
    return Object.defineProperties(sock, {
        user: {
            get: () => creds.me,
            enumerable: true,
            configurable: true
        },
        status: {
            get: sock.getStatus,
            enumerable: true,
            configurable: true
        }
    });
};
export default makeWASocket;
