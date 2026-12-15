import { Boom } from '@hapi/boom';
import { randomBytes } from 'crypto';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { spawn } from 'child_process';
import { proto } from 'protococktail';
import {} from 'stream';
import { CALL_AUDIO_PREFIX, CALL_VIDEO_PREFIX, MEDIA_KEYS, URL_REGEX, WA_DEFAULT_EPHEMERAL } from '../Defaults/index.js';
import { WAMessageStatus, WAProto } from '../Types/index.js';
import { isJidGroup, isJidNewsletter, isJidStatusBroadcast, isLidUser, isPnUser, jidNormalizedUser } from '../WABinary/index.js';
import { sha256 } from './crypto.js';
import { generateMessageIDV2, getKeyAuthor, unixTimestampSeconds } from './generics.js';
import { hasGroupStatusWrapper, isGroupStatusAddon, wrapGroupStatusMessage } from './group-status.js';
import { buildButtonsMessage, buildInteractiveMessage, buildListMessage, buildNativeFlowResponse, buildTemplateMessage } from './interactive-messages.js';
import { downloadContentFromMessage, encryptedStream, extractImageThumb, generateThumbnail, getAudioDuration, getAudioWaveform, getRawMediaUploadData, getStream, toBuffer } from './messages-media.js';
import { registerNewsletterMediaHandle } from './newsletter-media.js';
import { buildPaymentReminder, buildSplitPayment, buildSplitPaymentUpdate } from './payment-messages.js';
import { shouldIncludeReportingToken } from './reporting-utils.js';
import { NATIVE_FLOW_BUTTON_LIMIT, WEB_SUPPORTED_INTERACTIVE_FLOWS, getNativeFlowNameByButtonName } from './native-flow.js';
const MIMETYPE_MAP = {
    image: 'image/jpeg',
    video: 'video/mp4',
    document: 'application/pdf',
    audio: 'audio/ogg; codecs=opus',
    sticker: 'image/webp',
    'product-catalog-image': 'image/jpeg'
};
const MessageTypeProto = {
    image: WAProto.Message.ImageMessage,
    video: WAProto.Message.VideoMessage,
    audio: WAProto.Message.AudioMessage,
    sticker: WAProto.Message.StickerMessage,
    document: WAProto.Message.DocumentMessage
};
/**
 * Uses a regex to test whether the string contains a URL, and returns the URL if it does.
 * @param text eg. hello https://google.com
 * @returns the URL, eg. https://google.com
 */
export const extractUrlFromText = (text) => text.match(URL_REGEX)?.[0];
export const generateLinkPreviewIfRequired = async (text, getUrlInfo, logger) => {
    const url = extractUrlFromText(text);
    if (!!getUrlInfo && url) {
        try {
            const urlInfo = await getUrlInfo(url);
            return urlInfo;
        }
        catch (error) {
            // ignore if fails
            logger?.warn({ trace: error.stack }, 'url generation failed');
        }
    }
};
// used as fallbacks for the externalAdReply card builder when the caller doesn't supply its own branding
const LIBRARY_NAME = 'kelvdra/baileys';
const DONATE_URL = 'https://www.npmjs.com/package/@kelvdra/baileys';
/**
 * Builds a big, real link-preview thumbnail (the kind WhatsApp's own composer sends): the
 * image is uploaded to the media server as a `thumbnail-link` blob and its real width/height
 * are measured, because the client only downloads and draws the full-size cover when both
 * dimensions are present — otherwise it silently falls back to a small inline jpeg.
 * Pass `upload: false` (or `large: false` from the caller) to skip the upload and just get a
 * small inline jpegThumbnail.
 */
export const prepareLinkThumbnail = async (image, options, { thumbnailWidth = 640, upload = true } = {}) => {
    if (upload && typeof options?.upload !== 'function') {
        throw new Boom('a large link thumbnail has to be uploaded, so this needs an upload function', { statusCode: 400 });
    }
    const source = Buffer.isBuffer(image) ? image : await toBuffer(await getStream(image).then(({ stream }) => stream));
    let full;
    let width;
    let height;
    try {
        const probe = await extractImageThumb(source, thumbnailWidth);
        const original = probe.original;
        width = Math.min(thumbnailWidth, original.width);
        height = Math.round(original.height * width / original.width);
        full = width === thumbnailWidth ? probe.buffer : (await extractImageThumb(source, width)).buffer;
    }
    catch (error) {
        options.logger?.warn?.({ trace: error?.message }, 'no image library could measure the link thumbnail, so the card stays small');
        return { jpegThumbnail: source };
    }
    let jpegThumbnail;
    try {
        jpegThumbnail = (await extractImageThumb(source, Math.min(192, width))).buffer;
    }
    catch {
        jpegThumbnail = full;
    }
    if (!upload) {
        return { jpegThumbnail };
    }
    const blob = await encryptedStream(full, 'thumbnail-link', {
        logger: options.logger,
        opts: options.options
    });
    let result;
    try {
        result = await options.upload(blob.encFilePath, {
            fileEncSha256B64: blob.fileEncSha256.toString('base64'),
            mediaType: 'thumbnail-link',
            timeoutMs: options.mediaUploadTimeoutMs
        });
    }
    finally {
        fs.unlink(blob.encFilePath).catch(() => options.logger?.warn?.('failed to remove tmp file'));
    }
    return {
        jpegThumbnail,
        highQualityThumbnail: {
            directPath: result.directPath,
            mediaKey: blob.mediaKey,
            mediaKeyTimestamp: unixTimestampSeconds(),
            fileSha256: blob.fileSha256,
            fileEncSha256: blob.fileEncSha256,
            width,
            height
        }
    };
};
const assertColor = async (color) => {
    let assertedColor;
    if (typeof color === 'number') {
        assertedColor = color > 0 ? color : 0xffffffff + Number(color) + 1;
    }
    else {
        let hex = color.trim().replace('#', '');
        if (hex.length <= 6) {
            hex = 'FF' + hex.padStart(6, '0');
        }
        assertedColor = parseInt(hex, 16);
        return assertedColor;
    }
};
/**
 * Konversi audio apa pun (mp3, m4a, wav, dll) ke OGG/Opus mono,
 * format wajib WhatsApp untuk voice note (ptt).
 */
const convertToOpusPTT = (input) => new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', [
        '-i', 'pipe:0',
        '-vn',
        '-map_metadata', '-1',
        '-c:a', 'libopus',
        '-b:a', '48k',
        '-ar', '48000',
        '-ac', '1',
        '-application', 'voip',
        '-f', 'ogg',
        'pipe:1'
    ], { stdio: ['pipe', 'pipe', 'ignore'] });
    const chunks = [];
    ff.stdout.on('data', c => chunks.push(c));
    ff.on('error', reject);
    ff.on('close', code => {
        const out = Buffer.concat(chunks);
        if (code === 0 && out.length) resolve(out);
        else reject(new Error('ffmpeg exited with code ' + code));
    });
    ff.stdin.on('error', () => { });
    ff.stdin.end(input);
});
const isOggBuffer = (buf) => buf.length > 4 && buf.toString('latin1', 0, 4) === 'OggS';
/** Gabungkan gambar + audio menjadi video mp4 (audio menyatu di video). */
const imageAudioToVideo = async (image, audio, { startMs = 0, durationMs = 30000 } = {}) => {
    const id = randomBytes(8).toString('hex');
    const imgPath = join(tmpdir(), `${id}.img`);
    const audPath = join(tmpdir(), `${id}.aud`);
    const outPath = join(tmpdir(), `${id}.mp4`);
    await fs.writeFile(imgPath, image);
    await fs.writeFile(audPath, audio);
    try {
        await new Promise((resolve, reject) => {
            const ff = spawn('ffmpeg', [
                '-y',
                '-loop', '1', '-framerate', '25', '-i', imgPath,
                '-ss', String(startMs / 1000), '-t', String(durationMs / 1000), '-i', audPath,
                '-map', '0:v:0', '-map', '1:a:0',
                '-c:v', 'libx264', '-tune', 'stillimage', '-pix_fmt', 'yuv420p',
                '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
                '-c:a', 'aac', '-b:a', '128k',
                '-shortest', '-movflags', '+faststart',
                outPath
            ], { stdio: ['ignore', 'ignore', 'ignore'] });
            ff.on('error', reject);
            ff.on('close', code => code === 0 ? resolve() : reject(new Error('ffmpeg exited with code ' + code)));
        });
        return await fs.readFile(outPath);
    }
    finally {
        await Promise.all([imgPath, audPath, outPath].map(f => fs.unlink(f).catch(() => { })));
    }
};
const musicBytes = (v) => {
    if (typeof v === 'string') {
        return v.length ? Buffer.from(v, 'base64') : undefined;
    }
    return v && v.length ? v : undefined;
};
/**
 * Membangun InteractiveAnnotation berisi embeddedMusic.
 * songId & musicContentMediaId harus berasal dari katalog musik WhatsApp
 * (ambil dari pesan asli yang sudah memuat musik), tidak bisa dikarang.
 */
export const buildMusicAnnotation = (music) => {
    if (!music || (!music.audio && !music.customAudio && (!music.songId || !music.musicContentMediaId))) {
        throw new Boom('music butuh songId dan musicContentMediaId (kecuali memakai music.audio)', { statusCode: 400 });
    }
    const x = music.x ?? 0.25;
    const y = music.y ?? 0.416;
    const w = music.width ?? 0.5;
    const h = music.height ?? 0.168;
    const embeddedMusic = {
        musicContentMediaId: music.musicContentMediaId !== undefined ? String(music.musicContentMediaId) : undefined,
        songId: music.songId !== undefined ? String(music.songId) : undefined,
        author: music.author,
        title: music.title,
        artworkDirectPath: music.artworkDirectPath,
        artworkSha256: musicBytes(music.artworkSha256),
        artworkEncSha256: musicBytes(music.artworkEncSha256),
        artworkMediaKey: musicBytes(music.artworkMediaKey),
        artistAttribution: music.artistAttribution,
        countryBlocklist: musicBytes(music.countryBlocklist),
        isExplicit: !!music.isExplicit,
        musicSongStartTimeInMs: Number(music.musicSongStartTimeInMs ?? music.startTimeMs ?? 0),
        derivedContentStartTimeInMs: Number(music.derivedContentStartTimeInMs ?? 0),
        overlapDurationInMs: Number(music.overlapDurationInMs ?? music.durationMs ?? 30000)
    };
    return {
        polygonVertices: [
            { x, y },
            { x: x + w, y },
            { x: x + w, y: y + h },
            { x, y: y + h }
        ],
        shouldSkipConfirmation: true,
        embeddedContent: { embeddedMusic },
        embeddedAction: true
    };
};
export const prepareWAMessageMedia = async (message, options) => {
    const logger = options.logger;
    let mediaType;
    for (const key of MEDIA_KEYS) {
        if (key in message) {
            mediaType = key;
        }
    }
    if (!mediaType) {
        throw new Boom('Invalid media type', { statusCode: 400 });
    }
    const uploadData = {
        ...message,
        media: message[mediaType]
    };
    delete uploadData[mediaType];
    const isNewsletter = !!options.jid && isJidNewsletter(options.jid);
    // The protobuf cache holds encrypted chat media and cannot carry a newsletter upload handle.
    const cacheableKey = !isNewsletter &&
        typeof uploadData.media === 'object' &&
        'url' in uploadData.media &&
        !!uploadData.media.url &&
        !!options.mediaCache &&
        mediaType + ':' + uploadData.media.url.toString();
    if (mediaType === 'document' && !uploadData.fileName) {
        uploadData.fileName = 'file';
    }
    if (!uploadData.mimetype) {
        uploadData.mimetype = MIMETYPE_MAP[mediaType];
    }
    // voice note (ptt) di WhatsApp wajib OGG/Opus, jadi mimetype selalu dipaksa
    // (juga supaya cache hit tidak menimpa mimetype dengan audio/mpeg dll)
    const isPttAudio = mediaType === 'audio' && uploadData.ptt === true;
    if (isPttAudio) {
        uploadData.mimetype = 'audio/ogg; codecs=opus';
    }
    if (cacheableKey) {
        const mediaBuff = await options.mediaCache.get(cacheableKey);
        if (mediaBuff) {
            logger?.debug({ cacheableKey }, 'got media cache hit');
            const obj = proto.Message.decode(mediaBuff);
            const key = `${mediaType}Message`;
            Object.assign(obj[key], { ...uploadData, media: undefined });
            return obj;
        }
    }
    if (isPttAudio) {
        try {
            const { stream } = await getStream(uploadData.media, options.options);
            const src = await toBuffer(stream);
            if (isOggBuffer(src)) {
                uploadData.media = src;
            }
            else {
                uploadData.media = await convertToOpusPTT(src);
                logger?.debug('converted audio to ogg/opus for ptt');
            }
        }
        catch (error) {
            logger?.warn({ trace: error.stack }, 'failed to convert audio to opus, sending original (is ffmpeg installed?)');
        }
    }
    const requiresDurationComputation = mediaType === 'audio' && typeof uploadData.seconds === 'undefined';
    const requiresThumbnailComputation = (mediaType === 'image' || mediaType === 'video') && typeof uploadData['jpegThumbnail'] === 'undefined';
    const requiresWaveformProcessing = mediaType === 'audio' && uploadData.ptt === true && typeof uploadData.waveform === 'undefined';
    const requiresAudioBackground = options.backgroundColor && mediaType === 'audio' && uploadData.ptt === true;
    /** Fills in what the receiving client needs to render the media and the caller left out */
    const addMediaMetadata = async (filePath) => {
        try {
            if (requiresThumbnailComputation) {
                const { thumbnail, originalImageDimensions } = await generateThumbnail(filePath, mediaType, options);
                uploadData.jpegThumbnail = thumbnail;
                if (originalImageDimensions) {
                    uploadData.width ?? (uploadData.width = originalImageDimensions.width);
                    uploadData.height ?? (uploadData.height = originalImageDimensions.height);
                    logger?.debug('set dimensions');
                }
                logger?.debug('generated thumbnail');
            }
            if (requiresDurationComputation) {
                uploadData.seconds = await getAudioDuration(filePath);
                logger?.debug('computed audio duration');
            }
            if (requiresWaveformProcessing) {
                uploadData.waveform = await getAudioWaveform(filePath, logger);
                logger?.debug('processed waveform');
            }
            if (requiresAudioBackground) {
                uploadData.backgroundArgb = await assertColor(options.backgroundColor);
                logger?.debug('computed backgroundColor audio status');
            }
        }
        catch (error) {
            logger?.warn({ trace: error.stack }, 'failed to obtain extra info');
        }
    };
    if (isNewsletter) {
        logger?.info('Preparing raw media for newsletter');
        const { filePath, fileSha256, fileLength } = await getRawMediaUploadData(uploadData.media, options.mediaTypeOverride || mediaType, logger);
        let uploadType = mediaType;
        if (mediaType === 'video') {
            uploadType = uploadData.ptv ? 'ptv' : uploadData.gifPlayback ? 'gif' : 'video';
        }
        else if (mediaType === 'audio' && uploadData.ptt) {
            uploadType = 'ptt';
        }
        // channel media is sent unencrypted, so the uploaded file is the original
        const metadata = addMediaMetadata(filePath);
        let upload;
        try {
            upload = await options.upload(filePath, {
                fileEncSha256B64: fileSha256.toString('base64'),
                mediaType: uploadType,
                timeoutMs: options.mediaUploadTimeoutMs,
                newsletter: true
            });
        }
        finally {
            // addMediaMetadata never rejects; let it finish reading the file before it is removed
            await metadata;
            await fs.unlink(filePath).catch(err => logger?.warn({ err }, 'failed to remove temporary newsletter media'));
        }
        const { mediaUrl, directPath, handle } = upload;
        const obj = WAProto.Message.fromObject({
            // todo: add more support here
            [`${mediaType}Message`]: MessageTypeProto[mediaType].fromObject({
                url: mediaUrl,
                directPath,
                fileSha256,
                fileLength,
                ...uploadData,
                media: undefined
            })
        });
        if (uploadData.ptv) {
            obj.ptvMessage = obj.videoMessage;
            delete obj.videoMessage;
        }
        if (obj.stickerMessage) {
            obj.stickerMessage.stickerSentTs = Date.now();
        }
        if (handle) {
            const key = getContentType(obj);
            const payload = key && obj[key];
            if (payload && typeof payload === 'object') {
                registerNewsletterMediaHandle(payload, handle);
            }
        }
        return obj;
    }
    const requiresOriginalForSomeProcessing = requiresDurationComputation || requiresThumbnailComputation || requiresWaveformProcessing;
    const { mediaKey, encFilePath, originalFilePath, fileEncSha256, fileSha256, fileLength } = await encryptedStream(uploadData.media, options.mediaTypeOverride || mediaType, {
        logger,
        saveOriginalFileIfRequired: requiresOriginalForSomeProcessing,
        opts: options.options
    });
    const fileEncSha256B64 = fileEncSha256.toString('base64');
    const metadata = addMediaMetadata(originalFilePath);
    const { mediaUrl, directPath } = await (async () => {
        const result = await options.upload(encFilePath, {
            fileEncSha256B64,
            mediaType,
            timeoutMs: options.mediaUploadTimeoutMs
        });
        logger?.debug({ mediaType, cacheableKey }, 'uploaded media');
        return result;
    })().finally(async () => {
        // addMediaMetadata never rejects; let it finish reading the original before it is removed
        await metadata;
        try {
            await fs.unlink(encFilePath);
            if (originalFilePath) {
                await fs.unlink(originalFilePath);
            }
            logger?.debug('removed tmp files');
        }
        catch (error) {
            logger?.warn('failed to remove tmp file');
        }
    });
    const obj = WAProto.Message.fromObject({
        [`${mediaType}Message`]: MessageTypeProto[mediaType].fromObject({
            url: mediaUrl,
            directPath,
            mediaKey,
            fileEncSha256,
            fileSha256,
            fileLength,
            mediaKeyTimestamp: unixTimestampSeconds(),
            ...uploadData,
            media: undefined
        })
    });
    if (uploadData.ptv) {
        obj.ptvMessage = obj.videoMessage;
        delete obj.videoMessage;
    }
    if (cacheableKey) {
        logger?.debug({ cacheableKey }, 'set cache');
        await options.mediaCache.set(cacheableKey, WAProto.Message.encode(obj).finish());
    }
    return obj;
};
export const prepareDisappearingMessageSettingContent = (ephemeralExpiration) => {
    ephemeralExpiration = ephemeralExpiration || 0;
    const content = {
        ephemeralMessage: {
            message: {
                protocolMessage: {
                    type: WAProto.Message.ProtocolMessage.Type.EPHEMERAL_SETTING,
                    ephemeralExpiration
                }
            }
        }
    };
    return WAProto.Message.fromObject(content);
};
/**
 * Generate forwarded message content like WA does
 * @param message the message to forward
 * @param options.forceForward will show the message as forwarded even if it is from you
 */
export const generateForwardMessageContent = (message, forceForward) => {
    let content = message.message;
    if (!content) {
        throw new Boom('no content in message', { statusCode: 400 });
    }
    // hacky copy
    content = normalizeMessageContent(content);
    content = proto.Message.decode(proto.Message.encode(content).finish());
    let key = Object.keys(content)[0];
    let score = content?.[key]?.contextInfo?.forwardingScore || 0;
    score += message.key.fromMe && !forceForward ? 0 : 1;
    if (key === 'conversation') {
        content.extendedTextMessage = { text: content[key] };
        delete content.conversation;
        key = 'extendedTextMessage';
    }
    const key_ = content?.[key];
    if (score > 0) {
        key_.contextInfo = { forwardingScore: score, isForwarded: true };
    }
    else {
        key_.contextInfo = {};
    }
    return content;
};
export const hasNonNullishProperty = (message, key) => {
    return (typeof message === 'object' &&
        message !== null &&
        key in message &&
        message[key] !== null &&
        message[key] !== undefined);
};
function hasOptionalProperty(obj, key) {
    return typeof obj === 'object' && obj !== null && key in obj && obj[key] !== null;
}
const buttonLimitFor = buttons => buttons[0]?.name === 'quick_reply'
    ? NATIVE_FLOW_BUTTON_LIMIT.quickReply
    : NATIVE_FLOW_BUTTON_LIMIT.other;
export const nativeFlowButtonsViolateConstraints = (buttons = []) => {
    if (!buttons.length) {
        return false;
    }
    const isQuickReply = button => button?.name === 'quick_reply';
    const firstIsQuickReply = isQuickReply(buttons[0]);
    if (buttons.length > buttonLimitFor(buttons)) {
        return true;
    }
    return !buttons.slice(1).every(button => {
        const mapped = getNativeFlowNameByButtonName(button?.name);
        const nameAllowed = mapped == null || WEB_SUPPORTED_INTERACTIVE_FLOWS.includes(mapped);
        return nameAllowed && firstIsQuickReply === isQuickReply(button);
    });
};
const warnOnNativeFlowConstraints = (buttons, logger) => {
    if (!logger?.warn || !nativeFlowButtonsViolateConstraints(buttons)) {
        return;
    }
    const limit = buttonLimitFor(buttons);
    const kinds = [...new Set(buttons.map(button => button?.name))];
    logger.warn({ buttons: buttons.length, limit, kinds }, 'these native flow buttons break the client\'s button constraints, '
        + 'so it cannot work out a flow name and draws the whole message as unsupported: keep every button the same kind as the first '
        + `and at most ${limit} of them`);
};
const prepareNativeFlowButtons = (message, options) => {
    const buttons = message.nativeFlow;
    const correctedField = Array.isArray(buttons) ? buttons : buttons.buttons;
    const messageParamsJson = {};
    if (hasOptionalProperty(message, 'offerText') && !!message.offerText) {
        Object.assign(messageParamsJson, {
            limited_time_offer: {
                text: message.offerText || LIBRARY_NAME,
                url: message.offerUrl || DONATE_URL,
                copy_code: message.offerCode,
                expiration_time: message.offerExpiration
            }
        });
    }
    if (hasOptionalProperty(message, 'optionText') && !!message.optionText) {
        Object.assign(messageParamsJson, {
            bottom_sheet: {
                in_thread_buttons_limit: 1,
                divider_indices: Array.from({ length: correctedField.length }, (_, index) => index),
                list_title: message.optionTitle || '📄 Select Options',
                button_title: message.optionText
            }
        });
    }
    const prepared = correctedField.map(button => {
        const buttonText = button.text || button.buttonText;
        const buttonIcon = button.icon?.toUpperCase();
        if (hasOptionalProperty(button, 'id') && !!button.id) {
            return {
                name: 'quick_reply',
                buttonParamsJson: JSON.stringify({
                    display_text: buttonText || '👉🏻 Click',
                    id: button.id,
                    icon: buttonIcon
                })
            };
        }
        else if (hasOptionalProperty(button, 'copy') && !!button.copy) {
            return {
                name: 'cta_copy',
                buttonParamsJson: JSON.stringify({
                    display_text: buttonText || '📋 Copy',
                    copy_code: button.copy,
                    icon: buttonIcon
                })
            };
        }
        else if (hasOptionalProperty(button, 'url') && !!button.url) {
            return {
                name: 'cta_url',
                buttonParamsJson: JSON.stringify({
                    display_text: buttonText || '🌐 Visit',
                    url: button.url,
                    merchant_url: button.url,
                    webview_interaction: button.useWebview,
                    icon: buttonIcon
                })
            };
        }
        else if (hasOptionalProperty(button, 'call') && !!button.call) {
            return {
                name: 'cta_call',
                buttonParamsJson: JSON.stringify({
                    display_text: buttonText || '📞 Call',
                    phone_number: button.call,
                    icon: buttonIcon
                })
            };
        }
        else if (hasOptionalProperty(button, 'sections') && !!button.sections) {
            return {
                name: 'single_select',
                buttonParamsJson: JSON.stringify({
                    title: buttonText || '📋 Select',
                    sections: button.sections,
                    icon: buttonIcon
                })
            };
        }
        return button;
    });
    warnOnNativeFlowConstraints(prepared, options?.logger);
    return {
        buttons: prepared,
        messageParamsJson: JSON.stringify(messageParamsJson),
        name: message.flowName || 'mixed',
        messageVersion: 1
    };
};
export const generateWAMessageContent = async (message, options) => {
    var _a, _b;
    let m = {};
    const prepareInteractiveMedia = media => prepareWAMessageMedia(media, options);
    // Foto + audio sendiri (mis. url catbox) + info musik: audio digabung ke foto jadi video,
    // lalu stiker info musik ditempel sebagai annotation.
    if ('image' in message && message.music?.audio) {
        const { audio, ...musicMeta } = message.music;
        const { stream: imgStream } = await getStream(message.image, options.options);
        const { stream: audStream } = await getStream(audio, options.options);
        const imgBuf = await toBuffer(imgStream);
        const audBuf = await toBuffer(audStream);
        const startMs = Number(musicMeta.musicSongStartTimeInMs ?? musicMeta.startTimeMs ?? 0);
        const durationMs = Number(musicMeta.overlapDurationInMs ?? musicMeta.durationMs ?? 30000);
        const video = await imageAudioToVideo(imgBuf, audBuf, { startMs, durationMs });
        const { image: _img, ...rest } = message;
        message = { ...rest, video, mimetype: 'video/mp4', music: { ...musicMeta, customAudio: true } };
        if (typeof message.seconds === 'undefined') {
            try {
                message.seconds = Math.round(await getAudioDuration(video));
            }
            catch { /* opsional */ }
        }
    }
    if (hasNonNullishProperty(message, 'interactive')) {
        m.interactiveMessage = await buildInteractiveMessage(message.interactive, prepareInteractiveMedia, options.logger);
    }
    else if (hasNonNullishProperty(message, 'replyButtons')) {
        m.buttonsMessage = await buildButtonsMessage(message.replyButtons, prepareInteractiveMedia);
    }
    else if (hasNonNullishProperty(message, 'template')) {
        m.templateMessage = await buildTemplateMessage(message.template, prepareInteractiveMedia);
    }
    else if (hasNonNullishProperty(message, 'list')) {
        m.listMessage = buildListMessage(message.list);
    }
    else if (hasNonNullishProperty(message, 'nativeFlowResponse')) {
        m.interactiveResponseMessage = buildNativeFlowResponse(message.nativeFlowResponse);
    }
    else if (hasNonNullishProperty(message, 'richLink')) {
        const { text, url, title, description, image, large = true, previewType, thumbnailWidth, ...rest } = message.richLink;
        if (!url || typeof url !== 'string') {
            throw new Boom('richLink needs a url', { statusCode: 400 });
        }
        let body = text ?? url;
        if (!body.includes(url)) {
            body = `${body}\n\n${url}`;
        }
        const extContent = {
            ...rest,
            text: body,
            matchedText: url,
            title,
            description,
            previewType: previewType ?? 0
        };
        if (image) {
            const thumbnails = await prepareLinkThumbnail(image, options, { thumbnailWidth, upload: large });
            extContent.jpegThumbnail = thumbnails.jpegThumbnail;
            const hq = thumbnails.highQualityThumbnail;
            if (hq) {
                extContent.thumbnailDirectPath = hq.directPath;
                extContent.mediaKey = hq.mediaKey;
                extContent.mediaKeyTimestamp = hq.mediaKeyTimestamp;
                extContent.thumbnailSha256 = hq.fileSha256;
                extContent.thumbnailEncSha256 = hq.fileEncSha256;
                extContent.thumbnailWidth = hq.width;
                extContent.thumbnailHeight = hq.height;
            }
        }
        for (const key of Object.keys(extContent)) {
            if (extContent[key] === undefined) delete extContent[key];
        }
        m.extendedTextMessage = extContent;
    }
    else if (hasNonNullishProperty(message, 'text')) {
        const extContent = { text: message.text };
        let urlInfo = message.linkPreview;
        if (typeof urlInfo === 'undefined') {
            urlInfo = await generateLinkPreviewIfRequired(message.text, options.getUrlInfo, options.logger);
        }
        if (urlInfo?.image && !urlInfo.highQualityThumbnail) {
            urlInfo = {
                ...urlInfo,
                ...(await prepareLinkThumbnail(urlInfo.image, options, {
                    thumbnailWidth: urlInfo.thumbnailWidth,
                    upload: urlInfo.large !== false
                }))
            };
        }
        if (urlInfo) {
            extContent.matchedText = urlInfo['matched-text'];
            extContent.jpegThumbnail = urlInfo.jpegThumbnail;
            extContent.description = urlInfo.description;
            extContent.title = urlInfo.title;
            extContent.previewType = urlInfo.previewType ?? 0;
            const img = urlInfo.highQualityThumbnail;
            if (img) {
                extContent.thumbnailDirectPath = img.directPath;
                extContent.mediaKey = img.mediaKey;
                extContent.mediaKeyTimestamp = img.mediaKeyTimestamp;
                extContent.thumbnailWidth = img.width;
                extContent.thumbnailHeight = img.height;
                extContent.thumbnailSha256 = img.fileSha256;
                extContent.thumbnailEncSha256 = img.fileEncSha256;
            }
        }
        if (options.backgroundColor) {
            extContent.backgroundArgb = await assertColor(options.backgroundColor);
        }
        if (options.font) {
            extContent.font = options.font;
        }
        m.extendedTextMessage = extContent;
    }
    else if (hasNonNullishProperty(message, 'contacts')) {
        const contactLen = message.contacts.contacts.length;
        if (!contactLen) {
            throw new Boom('require atleast 1 contact', { statusCode: 400 });
        }
        if (contactLen === 1) {
            m.contactMessage = WAProto.Message.ContactMessage.create(message.contacts.contacts[0]);
        }
        else {
            m.contactsArrayMessage = WAProto.Message.ContactsArrayMessage.create(message.contacts);
        }
    }
    else if (hasNonNullishProperty(message, 'location')) {
        m.locationMessage = WAProto.Message.LocationMessage.create(message.location);
    }
    else if (hasNonNullishProperty(message, 'react')) {
        if (!message.react.senderTimestampMs) {
            message.react.senderTimestampMs = Date.now();
        }
        m.reactionMessage = WAProto.Message.ReactionMessage.create(message.react);
    }
    else if (hasNonNullishProperty(message, 'delete')) {
        m.protocolMessage = {
            key: message.delete,
            type: WAProto.Message.ProtocolMessage.Type.REVOKE
        };
    }
    else if (hasNonNullishProperty(message, 'forward')) {
        m = generateForwardMessageContent(message.forward, message.force);
    }
    else if (hasNonNullishProperty(message, 'disappearingMessagesInChat')) {
        const exp = typeof message.disappearingMessagesInChat === 'boolean'
            ? message.disappearingMessagesInChat
                ? WA_DEFAULT_EPHEMERAL
                : 0
            : message.disappearingMessagesInChat;
        m = prepareDisappearingMessageSettingContent(exp);
    }
    else if (hasNonNullishProperty(message, 'groupInvite')) {
        m.groupInviteMessage = {};
        m.groupInviteMessage.inviteCode = message.groupInvite.inviteCode;
        m.groupInviteMessage.inviteExpiration = message.groupInvite.inviteExpiration;
        m.groupInviteMessage.caption = message.groupInvite.text;
        m.groupInviteMessage.groupJid = message.groupInvite.jid;
        m.groupInviteMessage.groupName = message.groupInvite.subject;
        //TODO: use built-in interface and get disappearing mode info etc.
        //TODO: cache / use store!?
        if (options.getProfilePicUrl) {
            const pfpUrl = await options.getProfilePicUrl(message.groupInvite.jid, 'preview');
            if (pfpUrl) {
                const resp = await fetch(pfpUrl, { method: 'GET', dispatcher: options?.options?.dispatcher });
                if (resp.ok) {
                    const buf = Buffer.from(await resp.arrayBuffer());
                    m.groupInviteMessage.jpegThumbnail = buf;
                }
            }
        }
    }
    else if (hasNonNullishProperty(message, 'pin')) {
        m.pinInChatMessage = {};
        m.messageContextInfo = {};
        m.pinInChatMessage.key = message.pin;
        m.pinInChatMessage.type = message.type;
        m.pinInChatMessage.senderTimestampMs = Date.now();
        m.messageContextInfo.messageAddOnDurationInSecs = message.type === 1 ? message.time || 86400 : 0;
    }
    else if (hasNonNullishProperty(message, 'buttonReply')) {
        switch (message.type) {
            case 'list':
                m.listResponseMessage = {
                    title: message.buttonReply.title,
                    description: message.buttonReply.description,
                    singleSelectReply: {
                        selectedRowId: message.buttonReply.rowId
                    },
                    lisType: proto.Message.ListResponseMessage.ListType.SINGLE_SELECT
                }
                break
            case 'template':
                m.templateButtonReplyMessage = {
                    selectedDisplayText: message.buttonReply.displayText,
                    selectedId: message.buttonReply.id,
                    selectedIndex: message.buttonReply.index,
                    selectedCarouselCardIndex: message.buttonReply.carouselCardIndex
                };
                break;
            case 'plain':
                m.buttonsResponseMessage = {
                    selectedButtonId: message.buttonReply.id,
                    selectedDisplayText: message.buttonReply.displayText,
                    type: proto.Message.ButtonsResponseMessage.Type.DISPLAY_TEXT
                };
                break;
            case 'interactive':
                m.interactiveResponseMessage = {
                    body: {
                        text: message.buttonReply.displayText,
                        format: proto.Message.InteractiveResponseMessage.Body.Format.EXTENSIONS_1
                    },
                    nativeFlowResponseMessage: {
                        name: message.buttonReply.nativeFlows.name,
                        paramsJson: message.buttonReply.nativeFlows.paramsJson,
                        version: message.buttonReply.nativeFlows.version
                    }
                }
                break
        }
    }
    else if (hasOptionalProperty(message, 'ptv') && message.ptv && !(options.jid && isJidNewsletter(options.jid))) {
        const { videoMessage } = await prepareWAMessageMedia({ video: message.video }, options);
        m.ptvMessage = videoMessage;
    }
    else if (hasNonNullishProperty(message, 'product')) {
        const { imageMessage } = await prepareWAMessageMedia({ image: message.product.productImage }, options);
        m.productMessage = WAProto.Message.ProductMessage.create({
            ...message,
            product: {
                ...message.product,
                productImage: imageMessage
            }
        });
    }
    else if ('sections' in message && !!message.sections) {
        const listMessage = {
            title: message.title,
            buttonText: message.buttonText,
            footerText: message.footer,
            description: message.text,
            sections: message.sections,
            listType: proto.Message.ListMessage.ListType.SINGLE_SELECT
        }

        listMessage.contextInfo = {
            ...(message.contextInfo || {}),
            ...(message.mentions ? {
                mentionedJid: message.mentions
            } : {})
        }

        m = {
            listMessage
        }
    }
    else if (hasNonNullishProperty(message, 'listReply')) {
        m.listResponseMessage = { ...message.listReply };
    }
    else if (hasNonNullishProperty(message, 'event')) {
        m.eventMessage = {};
        const startTime = Math.floor(message.event.startDate.getTime() / 1000);
        if (message.event.call && options.getCallLink) {
            const token = await options.getCallLink(message.event.call, { startTime });
            m.eventMessage.joinLink = (message.event.call === 'audio' ? CALL_AUDIO_PREFIX : CALL_VIDEO_PREFIX) + token;
        }
        m.messageContextInfo = {
            // encKey
            messageSecret: message.event.messageSecret || randomBytes(32)
        };
        m.eventMessage.name = message.event.name;
        m.eventMessage.description = message.event.description;
        m.eventMessage.startTime = startTime;
        m.eventMessage.endTime = message.event.endDate ? message.event.endDate.getTime() / 1000 : undefined;
        m.eventMessage.isCanceled = message.event.isCancelled ?? false;
        m.eventMessage.extraGuestsAllowed = message.event.extraGuestsAllowed;
        m.eventMessage.isScheduleCall = message.event.isScheduleCall ?? false;
        m.eventMessage.location = message.event.location;
    }
    else if (hasNonNullishProperty(message, 'poll')) {
        (_a = message.poll).selectableCount || (_a.selectableCount = 0);
        (_b = message.poll).toAnnouncementGroup || (_b.toAnnouncementGroup = false);
        if (!Array.isArray(message.poll.values)) {
            throw new Boom('Invalid poll values', { statusCode: 400 });
        }
        if (message.poll.selectableCount < 0 || message.poll.selectableCount > message.poll.values.length) {
            throw new Boom(`poll.selectableCount in poll should be >= 0 and <= ${message.poll.values.length}`, {
                statusCode: 400
            });
        }
        m.messageContextInfo = {
            // encKey
            messageSecret: message.poll.messageSecret || randomBytes(32)
        };
        const { contentType, optionImageHashes } = message.poll;
        if ((contentType === 'IMAGE' || optionImageHashes) &&
            (contentType !== 'IMAGE' ||
                optionImageHashes?.length !== message.poll.values.length ||
                message.poll.values.some((_, index) => optionImageHashes[index]?.length !== 32))) {
            throw new Boom('Provide one SHA-256 image digest per image poll option', { statusCode: 400 });
        }
        const pollCreationMessage = {
            name: message.poll.name,
            selectableOptionsCount: message.poll.selectableCount,
            pollContentType: contentType && proto.Message.PollContentType[contentType],
            options: message.poll.values.map((optionName, index) => {
                const imageHash = optionImageHashes?.[index];
                if (!imageHash)
                    return { optionName };
                // WhatsApp matches the option against the child's fileSha256 using this hash.
                const nameHash = sha256(Buffer.from(optionName)).toString('hex');
                const optionHash = sha256(Buffer.from(nameHash + Buffer.from(imageHash).toString('base64'))).toString('hex');
                return { optionName, optionHash };
            })
        };
        if (message.poll.toAnnouncementGroup) {
            // poll v2 is for community announcement groups (single select and multiple)
            m.pollCreationMessageV2 = pollCreationMessage;
        }
        else {
            if (message.poll.selectableCount === 1 || contentType === 'IMAGE') {
                // WA Web uses v3 for single-select and image polls.
                m.pollCreationMessageV3 = pollCreationMessage;
            }
            else {
                // poll for multiple choice polls
                m.pollCreationMessage = pollCreationMessage;
            }
        }
    }
    else if ('payment' in message) {
        const requestPaymentMessage = {
            amount: {
                currencyCode: message.payment?.currency || 'IDR',
                offset: message.payment?.offset || 0,
                value: message.payment?.amount || 999999999
            },
            expiryTimestamp: message.payment?.expiry || 0,
            amount1000: message.payment?.amount || 999999999 * 1000,
            currencyCodeIso4217: message.payment?.currency || 'IDR',
            requestFrom: message.payment?.from || '0@s.whatsapp.net',
            noteMessage: {
                extendedTextMessage: {
                    text: message.payment?.note || 'Notes'
                }
            },
            background: {
                placeholderArgb: message.payment?.image?.placeholderArgb || 4278190080,
                textArgb: message.payment?.image?.textArgb || 4294967295,
                subtextArgb: message.payment?.image?.subtextArgb || 4294967295,
                type: 1
            }
        }

        requestPaymentMessage.noteMessage.extendedTextMessage.contextInfo = {
            ...(message.contextInfo || {}),
            ...(message.mentions ? {
                mentionedJid: message.mentions
            } : {})
        }

        m.requestPaymentMessage = requestPaymentMessage
    }
    else if ('stickerPack' in message) {
        const { stickers, cover, name, publisher, packId, description } = message.stickerPack;
        const { zip } = await import('fflate');

        if (!Array.isArray(stickers) || stickers.length === 0) {
            throw new Boom('Sticker pack must contain at least one sticker', { statusCode: 400 });
        }
        if (stickers.length > 120) {
            throw new Boom('Sticker pack exceeds the maximum limit of 120 stickers', { statusCode: 400 });
        }

        const stickerPackId = packId || generateMessageIDV2();
        const [_sharp, _jimp] = await Promise.all([
            import('sharp').catch(() => null),
            import('jimp').catch(() => null)
        ]);
        const lib = (_sharp || _jimp) ? { sharp: _sharp, jimp: _jimp } : null;
        if (!lib) {
            throw new Boom('No image processing library available (install sharp or jimp)', { statusCode: 500 });
        }

        const isWebPBuffer = (buf) => (
            buf.length >= 12 &&
            buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
            buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
        );
        const isAnimatedWebP = (buf) => {
            if (!isWebPBuffer(buf)) return false;
            let offset = 12;
            while (offset < buf.length - 8) {
                const fourCC = buf.toString('ascii', offset, offset + 4);
                const chunkSize = buf.readUInt32LE(offset + 4);
                if (fourCC === 'VP8X') {
                    const flagsOffset = offset + 8;
                    if (flagsOffset < buf.length && (buf[flagsOffset] & 0x02)) return true;
                } else if (fourCC === 'ANIM' || fourCC === 'ANMF') {
                    return true;
                }
                offset += 8 + chunkSize + (chunkSize % 2);
            }
            return false;
        };
        const imageToWebp = async (buffer) => {
            if (isWebPBuffer(buffer)) {
                if ('sharp' in lib && lib.sharp) {
                    return await lib.sharp.default(buffer)
                        .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
                        .webp({ quality: 75, effort: 6 })
                        .toBuffer();
                }
                return buffer;
            }
            if ('sharp' in lib && lib.sharp) {
                return await lib.sharp.default(buffer)
                    .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
                    .webp({ quality: 75, effort: 6 })
                    .toBuffer();
            }
            throw new Boom('No image processing library (sharp) available for converting sticker to WebP', { statusCode: 500 });
        };

        const stickerData = {};
        const stickerMetadata = [];
        for (let i = 0; i < stickers.length; i++) {
            const s = stickers[i];
            try {
                const { stream } = await getStream(s.data || s.sticker);
                const buffer = await toBuffer(stream);
                if (!buffer || buffer.length === 0) continue;
                const animated = isAnimatedWebP(buffer);
                const webpBuffer = await imageToWebp(buffer);
                if (webpBuffer.length > 1024 * 1024) continue;
                const hash = sha256(webpBuffer).toString('base64').replace(/\//g, '-').replace(/=/g, '');
                const fileName = `${hash}.webp`;
                stickerData[fileName] = [new Uint8Array(webpBuffer), { level: 6 }];
                stickerMetadata.push({
                    fileName,
                    mimetype: 'image/webp',
                    isAnimated: s.isAnimated ?? animated,
                    isLottie: s.isLottie || false,
                    emojis: s.emojis || [],
                    accessibilityLabel: s.accessibilityLabel || ''
                });
            } catch (err) {
                options.logger?.warn?.({ err }, 'failed processing sticker pack item');
            }
        }
        if (stickerMetadata.length === 0) {
            throw new Boom('No valid stickers could be processed', { statusCode: 400 });
        }

        const trayIconFileName = `${stickerPackId}.webp`;
        const coverBuffer = await toBuffer((await getStream(cover)).stream);
        const coverWebpBuffer = await imageToWebp(coverBuffer);
        stickerData[trayIconFileName] = [new Uint8Array(coverWebpBuffer), { level: 6 }];

        const zipBuffer = await new Promise((resolve, reject) => {
            zip(stickerData, { level: 6, memLevel: 9 }, (err, data) => {
                if (err) reject(err);
                else resolve(Buffer.from(data));
            });
        });
        if (zipBuffer.length > 10 * 1024 * 1024) {
            throw new Boom(`Sticker pack too large: ${(zipBuffer.length / 1024 / 1024).toFixed(2)}MB`, { statusCode: 400 });
        }

        const stickerPackUpload = await encryptedStream(zipBuffer, 'sticker-pack', {
            logger: options.logger,
            opts: options.options
        });
        const stickerPackUploadResult = await options.upload(stickerPackUpload.encFilePath, {
            fileEncSha256B64: stickerPackUpload.fileEncSha256.toString('base64'),
            mediaType: 'sticker-pack',
            timeoutMs: options.mediaUploadTimeoutMs || 300000
        });

        m.stickerPackMessage = {
            name,
            publisher,
            stickerPackId,
            packDescription: description,
            stickerPackOrigin: proto.Message.StickerPackMessage.StickerPackOrigin.THIRD_PARTY,
            stickerPackSize: zipBuffer.length,
            stickers: stickerMetadata,
            fileSha256: stickerPackUpload.fileSha256,
            fileEncSha256: stickerPackUpload.fileEncSha256,
            mediaKey: stickerPackUpload.mediaKey,
            directPath: stickerPackUploadResult.directPath,
            fileLength: stickerPackUpload.fileLength,
            mediaKeyTimestamp: unixTimestampSeconds(),
            trayIconFileName
        };

        try {
            let thumbnailBuffer;
            if ('sharp' in lib && lib.sharp) {
                try {
                    thumbnailBuffer = await lib.sharp.default(coverBuffer).resize(252, 252, { fit: 'cover' }).jpeg({ quality: 80 }).toBuffer();
                }
                catch (err) {
                    // sharp installed but broken at runtime (e.g. missing native binary) - fall back to jimp below
                    options.logger?.debug?.({ err }, 'sharp failed generating sticker pack thumbnail, falling back to jimp');
                }
            }
            if (!thumbnailBuffer && lib.jimp) {
                const jimpImage = await (lib.jimp.Jimp || lib.jimp.default).read(coverBuffer);
                thumbnailBuffer = await jimpImage.resize({ w: 252, h: 252 }).getBuffer('image/jpeg');
            }
            if (!thumbnailBuffer) {
                throw new Boom('No working image processing library available (sharp and/or jimp failed)');
            }
            const thumbUpload = await encryptedStream(thumbnailBuffer, 'thumbnail-sticker-pack', {
                logger: options.logger,
                opts: options.options,
                mediaKey: stickerPackUpload.mediaKey
            });
            const thumbUploadResult = await options.upload(thumbUpload.encFilePath, {
                fileEncSha256B64: thumbUpload.fileEncSha256.toString('base64'),
                mediaType: 'thumbnail-sticker-pack',
                timeoutMs: options.mediaUploadTimeoutMs || 60000
            });
            Object.assign(m.stickerPackMessage, {
                thumbnailDirectPath: thumbUploadResult.directPath,
                thumbnailSha256: thumbUpload.fileSha256,
                thumbnailEncSha256: thumbUpload.fileEncSha256,
                thumbnailHeight: 252,
                thumbnailWidth: 252,
                imageDataHash: sha256(thumbnailBuffer).toString('base64')
            });
        } catch (err) {
            options.logger?.warn?.({ err }, 'failed generating sticker pack thumbnail');
        }

        m.stickerPackMessage.contextInfo = {
            ...(message.contextInfo || {}),
            ...(message.mentions ? { mentionedJid: message.mentions } : {})
        };
    }
    else if (hasNonNullishProperty(message, 'album')) {
        m.albumMessage = {
            expectedImageCount: message.album.expectedImageCount,
            expectedVideoCount: message.album.expectedVideoCount
        };
    }
    else if (hasNonNullishProperty(message, 'sharePhoneNumber')) {
        m.protocolMessage = {
            type: proto.Message.ProtocolMessage.Type.SHARE_PHONE_NUMBER
        };
    }
    else if (hasNonNullishProperty(message, 'requestPhoneNumber')) {
        m.requestPhoneNumberMessage = {};
    }
    else if (hasNonNullishProperty(message, 'limitSharing')) {
        m.protocolMessage = {
            type: proto.Message.ProtocolMessage.Type.LIMIT_SHARING,
            limitSharing: {
                sharingLimited: message.limitSharing === true,
                trigger: 1,
                limitSharingSettingTimestamp: Date.now(),
                initiatedByMe: true
            }
        };
    }
    else if ('splitPayment' in message) {
        m.splitPaymentMessage = buildSplitPayment(message.splitPayment);
    }
    else if ('splitPaymentUpdate' in message) {
        m.splitPaymentUpdateMessage = buildSplitPaymentUpdate(message.splitPaymentUpdate);
    }
    else if ('paymentReminder' in message) {
        m.paymentReminderMessage = buildPaymentReminder(message.paymentReminder);
    }
    else {
        m = await prepareWAMessageMedia(message, options);
    }
    if ('buttons' in message && !!message.buttons) {
        const buttonsMessage = {
            buttons: message.buttons.map(b => ({
                ...b,
                type: proto.Message.ButtonsMessage.Button.Type.RESPONSE
            }))
        }

        if ('text' in message) {
            buttonsMessage.contentText = message.text
            buttonsMessage.headerType = proto.Message.ButtonsMessage.HeaderType.EMPTY
        } else {
            if ('caption' in message) {
                buttonsMessage.contentText = message.caption
            }

            const type = Object.keys(m)[0].replace('Message', '').toUpperCase()

            buttonsMessage.headerType = proto.Message.ButtonsMessage.HeaderType[type]

            Object.assign(buttonsMessage, m)
        }

        if ('footer' in message && !!message.footer) {
            buttonsMessage.footerText = message.footer
        }

        if ('title' in message && !!message.title) {
            buttonsMessage.text = message.title
            buttonsMessage.headerType = proto.Message.ButtonsMessage.HeaderType.TEXT
        }

        buttonsMessage.contextInfo = {
            ...(message.contextInfo || {}),
            ...(message.mentions ? {
                mentionedJid: message.mentions
            } : {})
        }

        m = {
            buttonsMessage
        }
    }
    if ('templateButtons' in message && !!message.templateButtons) {
        const hydratedTemplate = {
            hydratedButtons: message.templateButtons
        }

        if ('text' in message) {
            hydratedTemplate.hydratedContentText = message.text
        } else {
            if ('caption' in message) {
                hydratedTemplate.hydratedContentText = message.caption
            }

            Object.assign(hydratedTemplate, m)
        }

        if ('footer' in message && !!message.footer) {
            hydratedTemplate.hydratedFooterText = message.footer
        }

        hydratedTemplate.contextInfo = {
            ...(message.contextInfo || {}),
            ...(message.mentions ? {
                mentionedJid: message.mentions
            } : {})
        }

        m = {
            templateMessage: {
                hydratedTemplate
            }
        }
    }
    if ('interactiveButtons' in message && !!message.interactiveButtons) {    	
    	const interactiveMessage = {
    	   nativeFlowMessage: {
    	     buttons: message.interactiveButtons
          }
      }
      
      if ('text' in message) {
      	interactiveMessage.body = {
             text: message.text
          }, 
          interactiveMessage.header = {
             title: message.title,
             subtitle: message.subtitle, 
             hasMediaAttachment: false            
          }
      }
      
      else {
      	if ('caption' in message) {
      	interactiveMessage.body = {
              text: message.caption
           }
           
           interactiveMessage.header = {
             title: message.title, 
             subtitle: message.subtitle, 
             hasMediaAttachment: message.hasMediaAttachment ? message.hasMediaAttachment : false, 
             ...Object.assign(interactiveMessage, m)
            }
         }
      } 
      
      if ('footer' in message && !!message.footer) {
      	interactiveMessage.footer = {
             text: message.footer
          }
      }
      
      interactiveMessage.contextInfo = {
          ...(message.contextInfo || {}),
          ...(message.mentions ? { mentionedJid: message.mentions } : {})
      } 
      
      m = { interactiveMessage }
      
      m.messageContextInfo = {
            messageSecret: randomBytes(32)
        } 
   }
    if ('nativeFlow' in message && !!message.nativeFlow) {
        const interactiveMessage = {
            nativeFlowMessage: prepareNativeFlowButtons(message, options)
        };
        if (hasNonNullishProperty(message, 'bloksWidget')) {
            interactiveMessage.bloksWidget = message.bloksWidget;
        }
        if (hasOptionalProperty(message, 'bizJid')) {
            interactiveMessage.collectionMessage = {
                bizJid: message.bizJid,
                id: message.id,
                messageVersion: 1
            };
        }
        else if (hasOptionalProperty(message, 'shopSurface')) {
            interactiveMessage.shopStorefrontMessage = {
                surface: message.shopSurface,
                id: message.id,
                messageVersion: 1
            };
        }
        if ('text' in message) {
            interactiveMessage.body = { text: message.text };
        }
        else if ('caption' in message) {
            const hasHeaderMedia = !!(m.imageMessage || m.videoMessage || m.documentMessage || m.productMessage || m.locationMessage);
            if (!hasHeaderMedia) {
                throw new Boom('Invalid media type for interactive message header', { statusCode: 400 });
            }
            interactiveMessage.header = {
                title: message.title || '',
                subtitle: message.subtitle || '',
                hasMediaAttachment: hasHeaderMedia,
                ...m
            };
            interactiveMessage.body = { text: message.caption };
            if (hasOptionalProperty(message, 'thumbnail') && !!message.thumbnail) {
                interactiveMessage.jpegThumbnail = message.thumbnail;
            }
        }
        if (hasOptionalProperty(message, 'audioFooter')) {
            const { audioMessage } = await prepareWAMessageMedia({ audio: message.audioFooter }, options);
            interactiveMessage.footer = { audioMessage, hasMediaAttachment: true };
        }
        else if ('footer' in message && !!message.footer) {
            interactiveMessage.footer = { text: message.footer };
        }
        m = { interactiveMessage };
    }
   if ('collection' in message && !!message.collection) {
        const interactiveMessage = {
            collectionMessage: {
                bizJid: message.collection.bizJid,
                id: message.collection.id,
                messageVersion: message?.collection?.version
            }
        }

        if ('text' in message) {
            interactiveMessage.body = {
                    text: message.text
                },
                interactiveMessage.header = {
                    title: message.title,
                    subtitle: message.subtitle,
                    hasMediaAttachment: false
                }
        } else {
            if ('caption' in message) {
                interactiveMessage.body = {
                    text: message.caption
                }
                interactiveMessage.header = {
                    title: message.title,
                    subtitle: message.subtitle,
                    hasMediaAttachment: message.hasMediaAttachment ? message.hasMediaAttachment : false,
                    ...Object.assign(interactiveMessage, m)
                }
            }
        }

        if ('footer' in message && !!message.footer) {
            interactiveMessage.footer = {
                text: message.footer
            }
        }

        interactiveMessage.contextInfo = {
            ...(message.contextInfo || {}),
            ...(message.mentions ? {
                mentionedJid: message.mentions
            } : {})
        }

        m = {
            interactiveMessage
        }
    }
    if ('externalAdReply' in message && !!message.externalAdReply) {
        const messageType = Object.keys(m)[0];
        const key = m[messageType];
        const content = message.externalAdReply;
        if ('thumbnail' in content && content.thumbnail && !Buffer.isBuffer(content.thumbnail)) {
            throw new Boom('Thumbnail must in buffer type', { statusCode: 400 });
        }
        if (!content.url || typeof content.url !== 'string') {
            content.url = DONATE_URL;
        }
        const externalAdReply = {
            ...content,
            body: content.body,
            mediaType: content.mediaType || 1,
            renderLargerThumbnail: content.largeThumbnail,
            sourceUrl: content.url,
            thumbnail: content.thumbnail,
            title: content.title || LIBRARY_NAME
        };
        if (content.thumbnailUrl) {
            externalAdReply.thumbnailUrl = content.thumbnailUrl;
        }
        if (content.mediaUrl) {
            externalAdReply.mediaUrl = content.mediaUrl;
        }
        delete externalAdReply.subTitle;
        delete externalAdReply.largeThumbnail;
        delete externalAdReply.url;
        if (!externalAdReply.thumbnail && !externalAdReply.thumbnailUrl) {
            options.logger?.warn?.('externalAdReply has no thumbnail and no thumbnailUrl, so the card draws without a picture');
        }
        if (key && 'contextInfo' in key && !!key.contextInfo) {
            key.contextInfo.externalAdReply = { ...key.contextInfo.externalAdReply, ...externalAdReply };
        }
        else if (key) {
            key.contextInfo = { externalAdReply };
        }
    }
    if ((hasOptionalProperty(message, 'mentions') && message.mentions?.length) ||
        (hasOptionalProperty(message, 'mentionAll') && message.mentionAll)) {
        const messageType = Object.keys(m)[0];
        const key = m[messageType];
        if (key && 'contextInfo' in key) {
            key.contextInfo = key.contextInfo || {};
            if (message.mentions?.length) {
                key.contextInfo.mentionedJid = message.mentions;
            }
            if (message.mentionAll) {
                key.contextInfo.nonJidMentions = 1;
            }
        }
        else if (key) {
            key.contextInfo = {
                mentionedJid: message.mentions,
                nonJidMentions: message.mentionAll ? 1 : 0
            };
        }
    }
    // Musik pada foto/video (stiker musik seperti di status/IG): disisipkan sebagai
    // annotation -> embeddedContent -> embeddedMusic pada imageMessage / videoMessage.
    if ('music' in message && !!message.music) {
        const target = m.imageMessage || m.videoMessage;
        if (!target) {
            throw new Boom('music hanya bisa dipakai bersama image atau video', { statusCode: 400 });
        }
        target.annotations = [...(target.annotations || []), buildMusicAnnotation(message.music)];
        delete message.music;
    }
    // View once (teks, media, dll). Flag `viewOnce` juga diset di pesan dalamnya
    // (mis. extendedTextMessage.viewOnce) karena WhatsApp membaca flag itu untuk teks.
    const markInnerViewOnce = (inner) => {
        const key = getContentType(inner);
        const target = key && inner[key];
        const protoType = key && proto.Message[key.charAt(0).toUpperCase() + key.slice(1)];
        if (target && typeof target === 'object' && protoType?.prototype && 'viewOnce' in protoType.prototype) {
            target.viewOnce = true;
        }
    };
    if ('viewOnceV2Extension' in message && !!message.viewOnceV2Extension) {
        markInnerViewOnce(m);
        m = { viewOnceMessageV2Extension: { message: m } };
        delete message.viewOnceV2Extension;
    }
    else if ('viewOnceV2' in message && !!message.viewOnceV2) {
        markInnerViewOnce(m);
        m = { viewOnceMessageV2: { message: m } };
        delete message.viewOnceV2;
    }
    else if ('viewOnce' in message && !!message.viewOnce) {
        markInnerViewOnce(m);
        m = { viewOnceMessage: { message: m } };
    }
    // klien (termasuk WA Business) mengirim view once bersama messageSecret di messageContextInfo;
    // tanpa itu WA Business menolak dan menampilkan "versi WhatsApp tidak mendukung".
    if (m.viewOnceMessage || m.viewOnceMessageV2 || m.viewOnceMessageV2Extension) {
        m.messageContextInfo = m.messageContextInfo || {};
        if (!m.messageContextInfo.messageSecret) {
            m.messageContextInfo.messageSecret = randomBytes(32);
        }
    }
    if (hasOptionalProperty(message, 'edit')) {
        m = {
            protocolMessage: {
                key: message.edit,
                editedMessage: m,
                timestampMs: Date.now(),
                type: WAProto.Message.ProtocolMessage.Type.MESSAGE_EDIT
            }
        };
    }
    if (hasOptionalProperty(message, 'contextInfo') && !!message.contextInfo) {
        const messageType = Object.keys(m)[0];
        const key = m[messageType];
        if ('contextInfo' in key && !!key.contextInfo) {
            key.contextInfo = { ...key.contextInfo, ...message.contextInfo };
        }
        else if (key) {
            key.contextInfo = message.contextInfo;
        }
    }
    if (hasOptionalProperty(message, 'albumParentKey') && !!message.albumParentKey) {
        m.messageContextInfo = {
            ...m.messageContextInfo,
            messageAssociation: {
                associationType: WAProto.MessageAssociation.AssociationType.MEDIA_ALBUM,
                parentMessageKey: message.albumParentKey
            }
        };
    }
    if (shouldIncludeReportingToken(m)) {
        m.messageContextInfo = m.messageContextInfo || {};
        if (!m.messageContextInfo.messageSecret) {
            m.messageContextInfo.messageSecret = randomBytes(32);
        }
    }
    return WAProto.Message.create(m);
};
export const generateWAMessageFromContent = (jid, message, options) => {
    // set timestamp to now
    // if not specified
    if (!options.timestamp) {
        options.timestamp = new Date();
    }
    const innerMessage = normalizeMessageContent(message);
    const key = getContentType(innerMessage);
    const timestamp = unixTimestampSeconds(options.timestamp);
    const { quoted, userJid } = options;
    if (quoted && !isJidNewsletter(jid)) {
        const participant = quoted.key.fromMe
            ? userJid // TODO: Add support for LIDs
            : quoted.participant || quoted.key.participant || quoted.key.remoteJid;
        let quotedMsg = normalizeMessageContent(quoted.message);
        const msgType = getContentType(quotedMsg);
        // strip any redundant properties
        quotedMsg = proto.Message.create({ [msgType]: quotedMsg[msgType] });
        const quotedContent = quotedMsg[msgType];
        if (typeof quotedContent === 'object' && quotedContent && 'contextInfo' in quotedContent) {
            delete quotedContent.contextInfo;
        }
        const contextInfo = ('contextInfo' in innerMessage[key] && innerMessage[key]?.contextInfo) || {};
        contextInfo.participant = jidNormalizedUser(participant);
        contextInfo.stanzaId = quoted.key.id;
        contextInfo.quotedMessage = quotedMsg;
        // if a participant is quoted, then it must be a group
        // hence, remoteJid of group must also be entered
        if (jid !== quoted.key.remoteJid) {
            contextInfo.remoteJid = quoted.key.remoteJid;
        }
        if (contextInfo && innerMessage[key]) {
            /* @ts-ignore */
            innerMessage[key].contextInfo = contextInfo;
        }
    }
    if (
    // if we want to send a disappearing message
    !!options?.ephemeralExpiration &&
        // and it's not a protocol message -- delete, toggle disappear message
        key !== 'protocolMessage' &&
        // already not converted to disappearing message
        key !== 'ephemeralMessage' &&
        // newsletters don't support ephemeral messages
        !isJidNewsletter(jid)) {
        /* @ts-ignore */
        innerMessage[key].contextInfo = {
            ...(innerMessage[key].contextInfo || {}),
            expiration: options.ephemeralExpiration || WA_DEFAULT_EPHEMERAL
            //ephemeralSettingTimestamp: options.ephemeralOptions.eph_setting_ts?.toString()
        };
    }
    // an already wrapped post (e.g. a stored one being regenerated) is still a post, not an addon
    const isGroupStatusPost = !!options.groupStatus && (hasGroupStatusWrapper(message) || !isGroupStatusAddon(message));
    if (options.groupStatus) {
        if (!isJidGroup(jid)) {
            throw new Boom('Group statuses can only be sent to a group', { statusCode: 400 });
        }
        message = wrapGroupStatusMessage(message);
    }
    const messageContextInfo = message.messageContextInfo;
    if (messageContextInfo?.messageSecret && (isPnUser(jid) || isLidUser(jid)) && !messageContextInfo.deviceListMetadata) {
        messageContextInfo.deviceListMetadata = {
            recipientKeyHash: randomBytes(10),
            recipientTimestamp: unixTimestampSeconds()
        };
        messageContextInfo.deviceListMetadataVersion = 2;
    }
    // Pesan AIRich (botForwardedMessage / richResponseMessage) memakai field bersarang berupa objek biasa dan
    // bytes berupa string base64. Base kelvdra lama memakai Message.fromObject (konversi penuh ke tipe protobuf),
    // sedangkan Baileys 7.2.0 memakai create (tanpa konversi). Untuk AIRich dipertahankan fromObject agar
    // bentuk pesan di kawat sama persis dengan base lama.
    message = (message.botForwardedMessage || message.richResponseMessage)
        ? WAProto.Message.fromObject(message)
        : WAProto.Message.create(message);
    const messageJSON = {
        key: {
            remoteJid: jid,
            fromMe: true,
            id: options?.messageId || generateMessageIDV2()
        },
        message: message,
        messageTimestamp: timestamp,
        messageStubParameters: [],
        participant: isJidGroup(jid) || isJidStatusBroadcast(jid) ? userJid : undefined, // TODO: Add support for LIDs
        status: WAMessageStatus.PENDING
    };
    const fullMessage = WAProto.WebMessageInfo.fromObject(messageJSON);
    if (isGroupStatusPost) {
        fullMessage.isGroupStatus = true;
    }
    return fullMessage;
};
export const generateWAMessage = async (jid, content, options) => {
    // ensure msg ID is with every log
    options.logger = options?.logger?.child({ msgId: options.messageId });
    // Pass jid in the options to generateWAMessageContent
    return generateWAMessageFromContent(jid, await generateWAMessageContent(content, { ...options, jid }), options);
};
/** Get the key to access the true type of content */
export const getContentType = (content) => {
    if (content) {
        const keys = Object.keys(content);
        const key = keys.find(k => (k === 'conversation' || k.includes('Message')) && k !== 'senderKeyDistributionMessage');
        return key;
    }
};
/**
 * Normalizes ephemeral, view once messages to regular message content
 * Eg. image messages in ephemeral messages, in view once messages etc.
 * @param content
 * @returns
 */
export const normalizeMessageContent = (content) => {
    if (!content) {
        return undefined;
    }
    // set max iterations to prevent an infinite loop
    for (let i = 0; i < 5; i++) {
        const inner = getFutureProofMessage(content);
        if (!inner) {
            break;
        }
        content = inner.message;
    }
    return content;
    function getFutureProofMessage(message) {
        return (message?.ephemeralMessage ||
            message?.viewOnceMessage ||
            message?.documentWithCaptionMessage ||
            message?.viewOnceMessageV2 ||
            message?.viewOnceMessageV2Extension ||
            message?.editedMessage ||
            message?.associatedChildMessage ||
            message?.pollCreationOptionImageMessage ||
            message?.groupStatusMessage ||
            message?.groupStatusMessageV2 ||
            message?.groupMentionedMessage ||
            message?.botInvokeMessage ||
            message?.lottieStickerMessage ||
            message?.eventCoverImage ||
            message?.statusMentionMessage ||
            message?.groupStatusMentionMessage ||
            message?.pollCreationMessageV4 ||
            message?.pollCreationMessageV5 ||
            message?.statusAddYours ||
            message?.limitSharingMessage ||
            message?.botTaskMessage ||
            message?.questionMessage ||
            message?.botForwardedMessage);
    }
};
/**
 * Extract the true message content from a message
 * Eg. extracts the inner message from a disappearing message/view once message
 */
export const extractMessageContent = (content) => {
    const extractFromTemplateMessage = (msg) => {
        if (msg.imageMessage) {
            return { imageMessage: msg.imageMessage };
        }
        else if (msg.documentMessage) {
            return { documentMessage: msg.documentMessage };
        }
        else if (msg.videoMessage) {
            return { videoMessage: msg.videoMessage };
        }
        else if (msg.locationMessage) {
            return { locationMessage: msg.locationMessage };
        }
        else {
            return {
                conversation: 'contentText' in msg ? msg.contentText : 'hydratedContentText' in msg ? msg.hydratedContentText : ''
            };
        }
    };
    content = normalizeMessageContent(content);
    if (content?.buttonsMessage) {
        return extractFromTemplateMessage(content.buttonsMessage);
    }
    if (content?.templateMessage?.hydratedFourRowTemplate) {
        return extractFromTemplateMessage(content?.templateMessage?.hydratedFourRowTemplate);
    }
    if (content?.templateMessage?.hydratedTemplate) {
        return extractFromTemplateMessage(content?.templateMessage?.hydratedTemplate);
    }
    if (content?.templateMessage?.fourRowTemplate) {
        return extractFromTemplateMessage(content?.templateMessage?.fourRowTemplate);
    }
    return content;
};
/**
 * Returns the device predicted by message ID
 */
export const getDevice = (id) => /^3A.{18}$/.test(id)
    ? 'ios'
    : /^3E.{20}$/.test(id)
        ? 'web'
        : /^(.{21}|.{32})$/.test(id)
            ? 'android'
            : /^(3F|.{18}$)/.test(id)
                ? 'desktop'
                : 'unknown';
/** Upserts a receipt in the message */
export const updateMessageWithReceipt = (msg, receipt) => {
    msg.userReceipt = msg.userReceipt || [];
    const recp = msg.userReceipt.find(m => m.userJid === receipt.userJid);
    if (recp) {
        Object.assign(recp, receipt);
    }
    else {
        msg.userReceipt.push(receipt);
    }
};
/** Update the message with a new reaction */
export const updateMessageWithReaction = (msg, reaction) => {
    const authorID = getKeyAuthor(reaction.key);
    const reactions = (msg.reactions || []).filter(r => getKeyAuthor(r.key) !== authorID);
    reaction.text = reaction.text || '';
    reactions.push(reaction);
    msg.reactions = reactions;
};
/** Update the message with a new poll update */
export const updateMessageWithPollUpdate = (msg, update) => {
    const authorID = getKeyAuthor(update.pollUpdateMessageKey);
    const reactions = (msg.pollUpdates || []).filter(r => getKeyAuthor(r.pollUpdateMessageKey) !== authorID);
    if (update.vote?.selectedOptions?.length) {
        reactions.push(update);
    }
    msg.pollUpdates = reactions;
};
/** Update the message with a new event response */
export const updateMessageWithEventResponse = (msg, update) => {
    const authorID = getKeyAuthor(update.eventResponseMessageKey);
    const responses = (msg.eventResponses || []).filter(r => getKeyAuthor(r.eventResponseMessageKey) !== authorID);
    responses.push(update);
    msg.eventResponses = responses;
};
/**
 * Aggregates all poll updates in a poll.
 * @param msg the poll creation message
 * @param meId your jid
 * @returns A list of options & their voters
 */
export function getAggregateVotesInPollMessage({ message, pollUpdates }, meId) {
    const opts = message?.pollCreationMessage?.options ||
        message?.pollCreationMessageV2?.options ||
        message?.pollCreationMessageV3?.options ||
        [];
    const voteHashMap = opts.reduce((acc, opt) => {
        const hash = sha256(Buffer.from(opt.optionName || '')).toString();
        acc[hash] = {
            name: opt.optionName || '',
            voters: []
        };
        return acc;
    }, {});
    for (const update of pollUpdates || []) {
        const { vote } = update;
        if (!vote) {
            continue;
        }
        for (const option of vote.selectedOptions || []) {
            const hash = option.toString();
            let data = voteHashMap[hash];
            if (!data) {
                voteHashMap[hash] = {
                    name: 'Unknown',
                    voters: []
                };
                data = voteHashMap[hash];
            }
            voteHashMap[hash].voters.push(getKeyAuthor(update.pollUpdateMessageKey, meId));
        }
    }
    return Object.values(voteHashMap);
}
/**
 * Aggregates all event responses in an event message.
 * @param msg the event creation message
 * @param meId your jid
 * @returns A list of response types & their responders
 */
export function getAggregateResponsesInEventMessage({ eventResponses }, meId) {
    const responseTypes = ['GOING', 'NOT_GOING', 'MAYBE'];
    const responseMap = {};
    for (const type of responseTypes) {
        responseMap[type] = {
            response: type,
            responders: []
        };
    }
    for (const update of eventResponses || []) {
        const responseType = update.eventResponse || 'UNKNOWN';
        if (responseType !== 'UNKNOWN' && responseMap[responseType]) {
            responseMap[responseType].responders.push(getKeyAuthor(update.eventResponseMessageKey, meId));
        }
    }
    return Object.values(responseMap);
}
/** Given a list of message keys, aggregates them by chat & sender. Useful for sending read receipts in bulk */
export const aggregateMessageKeysNotFromMe = (keys) => {
    const keyMap = {};
    for (const { remoteJid, id, participant, fromMe } of keys) {
        if (!fromMe) {
            const uqKey = `${remoteJid}:${participant || ''}`;
            if (!keyMap[uqKey]) {
                keyMap[uqKey] = {
                    jid: remoteJid,
                    participant: participant,
                    messageIds: []
                };
            }
            keyMap[uqKey].messageIds.push(id);
        }
    }
    return Object.values(keyMap);
};
const REUPLOAD_REQUIRED_STATUS = [410, 404];
/**
 * Downloads the given message. Throws an error if it's not a media message
 */
export const downloadMediaMessage = async (message, type, options, ctx) => {
    const result = await downloadMsg().catch(async (error) => {
        // the media fetch throws a Boom, which carries the HTTP status on output.statusCode
        const status = error?.output?.statusCode ?? error?.status;
        if (ctx && typeof status === 'number' && REUPLOAD_REQUIRED_STATUS.includes(status)) {
            ctx.logger.info({ key: message.key }, 'sending reupload media request...');
            // request reupload
            message = await ctx.reuploadRequest(message);
            const result = await downloadMsg();
            return result;
        }
        throw error;
    });
    return result;
    async function downloadMsg() {
        const mContent = extractMessageContent(message.message);
        if (!mContent) {
            throw new Boom('No message present', { statusCode: 400, data: message });
        }
        const contentType = getContentType(mContent);
        let mediaType = contentType?.replace('Message', '');
        const media = mContent[contentType];
        if (!media || typeof media !== 'object' || (!('url' in media) && !('thumbnailDirectPath' in media))) {
            throw new Boom(`"${contentType}" message is not a media message`);
        }
        let download;
        if ('thumbnailDirectPath' in media && !('url' in media)) {
            download = {
                directPath: media.thumbnailDirectPath,
                mediaKey: media.mediaKey
            };
            mediaType = 'thumbnail-link';
        }
        else {
            download = media;
        }
        const stream = await downloadContentFromMessage(download, mediaType, options);
        if (type === 'buffer') {
            const bufferArray = [];
            for await (const chunk of stream) {
                bufferArray.push(chunk);
            }
            return Buffer.concat(bufferArray);
        }
        return stream;
    }
};
/** Checks whether the given message is a media message; if it is returns the inner content */
export const assertMediaContent = (content) => {
    content = extractMessageContent(content);
    const mediaContent = content?.documentMessage ||
        content?.imageMessage ||
        content?.videoMessage ||
        content?.audioMessage ||
        content?.stickerMessage;
    if (!mediaContent) {
        throw new Boom('given message is not a media message', { statusCode: 400, data: content });
    }
    return mediaContent;
};
export const patchMessageForMdIfRequired = (message) => {
    if (message?.buttonsMessage || message?.templateMessage || message?.listMessage || message?.interactiveMessage?.nativeFlowMesaage) {
        message = {
            viewOnceMessageV2Extension: {
                message: {
                    messageContextInfo: {
                        deviceListMetadataVersion: 2,
                        deviceListMetadata: {}
                    },
                    ...message
                }
            }
        }
    }
    return message
}

