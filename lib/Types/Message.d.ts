import { proto } from 'protococktail';
import type { Readable } from 'stream';
import type { URL } from 'url';
import type { MediaType } from '../Defaults/index.js';
import type { BinaryNode } from '../WABinary/index.js';
import type { GroupMetadata } from './GroupMetadata.js';
import type { InteractiveMessageOptions, ListOptions, NativeFlowResponseOptions, ReplyButtonsOptions, TemplateOptions } from './Interactive.js';
import type { WAMessageAssociationType } from './MessageAssociation.js';
import type { CacheStore } from './Socket.js';
export { proto as WAProto };
export type { WAMessageAssociationType } from './MessageAssociation.js';
/**
 * `Message.PollAddOptionMessage` (Message field 121 in WhatsApp Web): an option added to a
 * poll after it was created. protococktail does not ship it yet, so Baileys codes it by hand
 * where it reads one (group history bundles).
 */
export type PollAddOptionMessage = {
    pollCreationMessageKey?: proto.IMessageKey;
    addOption?: {
        optionName?: string;
        optionHash?: string;
        optionDatetime?: number;
    };
    metadata?: {
        pollNameHash?: Uint8Array;
        lastEditStanzaId?: string;
    };
};
export type WAMessage = proto.IWebMessageInfo & {
    key: WAMessageKey;
    /** A publication audience, never inferred from a quoted status or mention. */
    statusKind?: 'personal' | 'group' | 'channel';
    messageStubParameters?: any;
    category?: string;
    retryCount?: number;
    /**
     * Set when the message is a group status post, or an addon (reaction, revoke) the server
     * flagged as belonging to a group status. `key.remoteJid` is the group and `key.participant`
     * the author. Not part of the protobuf, so stores that serialise `WebMessageInfo` drop it;
     * `isGroupStatusMessage` also checks the `groupStatusMessageV2` wrapper.
     */
    isGroupStatus?: boolean;
    /** the added poll option of a poll add-option message imported from a group history bundle */
    pollAddOption?: PollAddOptionMessage;
};
export type WAMessageContent = proto.IMessage;
export type WAContactMessage = proto.Message.IContactMessage;
export type WAContactsArrayMessage = proto.Message.IContactsArrayMessage;
export type WAMessageKey = proto.IMessageKey & {
    remoteJidAlt?: string;
    remoteJidUsername?: string;
    participantAlt?: string;
    participantUsername?: string;
    server_id?: string;
    addressingMode?: string;
    isViewOnce?: boolean;
};
export type WATextMessage = proto.Message.IExtendedTextMessage;
export type WAContextInfo = proto.IContextInfo;
export type WALocationMessage = proto.Message.ILocationMessage;
export type WAGenericMediaMessage = proto.Message.IVideoMessage | proto.Message.IImageMessage | proto.Message.IAudioMessage | proto.Message.IDocumentMessage | proto.Message.IStickerMessage;
export declare const WAMessageStubType: typeof proto.WebMessageInfo.StubType;
export declare const WAMessageStatus: typeof proto.WebMessageInfo.Status;
import type { ILogger } from '../Utils/logger.js';
export type WAMediaPayloadURL = {
    url: URL | string;
};
export type WAMediaPayloadStream = {
    stream: Readable;
};
export type WAMediaUpload = Buffer | WAMediaPayloadStream | WAMediaPayloadURL;
/** Set of message types that are supported by the library */
export type MessageType = keyof proto.Message;
export declare enum WAMessageAddressingMode {
    PN = "pn",
    LID = "lid"
}
export type MessageWithContextInfo = 'imageMessage' | 'contactMessage' | 'locationMessage' | 'extendedTextMessage' | 'documentMessage' | 'audioMessage' | 'videoMessage' | 'call' | 'contactsArrayMessage' | 'liveLocationMessage' | 'templateMessage' | 'stickerMessage' | 'groupInviteMessage' | 'templateButtonReplyMessage' | 'productMessage' | 'listMessage' | 'orderMessage' | 'listResponseMessage' | 'buttonsMessage' | 'buttonsResponseMessage' | 'interactiveMessage' | 'interactiveResponseMessage' | 'pollCreationMessage' | 'requestPhoneNumberMessage' | 'messageHistoryBundle' | 'eventMessage' | 'newsletterAdminInviteMessage' | 'albumMessage' | 'stickerPackMessage' | 'pollResultSnapshotMessage' | 'messageHistoryNotice';
export type DownloadableMessage = {
    mediaKey?: Uint8Array | null;
    directPath?: string | null;
    url?: string | null;
};
export type MessageReceiptType = 'read' | 'read-self' | 'hist_sync' | 'peer_msg' | 'sender' | 'inactive' | 'played' | undefined;
export type MediaConnInfo = {
    auth: string;
    ttl: number;
    hosts: {
        hostname: string;
        maxContentLengthBytes: number;
    }[];
    fetchDate: Date;
};
export interface WAUrlInfo {
    'canonical-url': string;
    'matched-text': string;
    title: string;
    description?: string;
    jpegThumbnail?: Buffer;
    highQualityThumbnail?: proto.Message.IImageMessage;
    originalThumbnailUrl?: string;
}
type Mentionable = {
    /** list of jids that are mentioned in the accompanying text */
    mentions?: string[];
    /** mention all */
    mentionAll?: boolean;
};
type Contextable = {
    /** add contextInfo to the message */
    contextInfo?: proto.IContextInfo;
};
type ViewOnce = {
    viewOnce?: boolean;
};
type Editable = {
    edit?: WAMessageKey;
};
type WithDimensions = {
    width?: number;
    height?: number;
};
export type PollMessageOptions = {
    name: string;
    selectableCount?: number;
    values: string[];
    /**
     * Poll option type. Defaults to text options.
     * `'IMAGE'` makes an image poll: pass `optionImageHashes`, then send each option image
     * with a `MEDIA_POLL` association to the poll.
     */
    contentType?: 'TEXT' | 'IMAGE';
    /** Required when `contentType` is `'IMAGE'`. SHA-256 digest of each option image, in the same order as values. WhatsApp Web uses these to match the images to their options. */
    optionImageHashes?: Uint8Array[];
    /** 32 byte message secret to encrypt poll selections */
    messageSecret?: Uint8Array;
    toAnnouncementGroup?: boolean;
};
export type EventMessageOptions = {
    name: string;
    description?: string;
    startDate: Date;
    endDate?: Date;
    location?: WALocationMessage;
    call?: 'audio' | 'video';
    isCancelled?: boolean;
    isScheduleCall?: boolean;
    extraGuestsAllowed?: boolean;
    messageSecret?: Uint8Array<ArrayBufferLike>;
};
export type AlbumMessageOptions = {
    /** Number of images expected in the album */
    expectedImageCount?: number;
    /** Number of videos expected in the album */
    expectedVideoCount?: number;
};
type SharePhoneNumber = {
    sharePhoneNumber: boolean;
};
type RequestPhoneNumber = {
    requestPhoneNumber: boolean;
};
type AssociableMessage = {
    /** Link this message to a previously sent message by passing that message or its key. */
    association?: {
        type: WAMessageAssociationType;
        parent: WAMessageKey | WAMessage;
    };
};
export type AnyMediaMessageContent = (({
    image: WAMediaUpload;
    caption?: string;
    jpegThumbnail?: string;
} & Mentionable & Contextable & WithDimensions) | ({
    video: WAMediaUpload;
    caption?: string;
    gifPlayback?: boolean;
    jpegThumbnail?: string;
    /** if set to true, will send as a `video note` */
    ptv?: boolean;
} & Mentionable & Contextable & WithDimensions) | {
    audio: WAMediaUpload;
    /** if set to true, will send as a `voice note` */
    ptt?: boolean;
    /** optionally tell the duration of the audio */
    seconds?: number;
} | ({
    sticker: WAMediaUpload;
    isAnimated?: boolean;
} & WithDimensions) | ({
    document: WAMediaUpload;
    mimetype: string;
    fileName?: string;
    caption?: string;
} & Contextable)) & {
    mimetype?: string;
} & Editable & AssociableMessage & {
    /** @deprecated Use `association: { type: 'MEDIA_ALBUM', parent: albumParentKey }` instead. */
    albumParentKey?: WAMessageKey;
};
export type ButtonReplyInfo = {
    displayText: string;
    id: string;
    index: number;
    /** Index of the carousel card whose button was pressed (template replies only) */
    carouselCardIndex?: number;
};
/**
 * Text or media with reply buttons, sent as a `buttonsMessage`.
 * Recipients reply with a `buttonsResponseMessage`.
 *
 * @example
 * ```ts
 * await sock.sendMessage(jid, {
 * 	replyButtons: {
 * 		body: 'Continue?',
 * 		buttons: [
 * 			{ id: 'yes', text: 'Yes' },
 * 			{ id: 'no', text: 'No' }
 * 		]
 * 	}
 * })
 * ```
 */
export type ButtonsMessageContent = {
    replyButtons: ReplyButtonsOptions;
} & Mentionable & Contextable;
/**
 * Text or media with template buttons, sent as a `templateMessage`.
 * WhatsApp shows templates only when they come from the Business API, so recipients usually
 * see nothing. Prefer `interactive` for new code.
 */
export type TemplateMessageContent = {
    template: TemplateOptions;
} & Mentionable & Contextable;
/** A single-select list, sent as a `listMessage`. Recipients reply with a `listResponseMessage`. */
export type ListMessageContent = {
    list: ListOptions;
} & Mentionable & Contextable;
/** An `interactiveMessage` with native flow buttons or a carousel */
export type InteractiveMessageContent = {
    interactive: InteractiveMessageOptions;
} & Mentionable & Contextable;
export type GroupInviteInfo = {
    inviteCode: string;
    inviteExpiration: number;
    text: string;
    jid: string;
    subject: string;
};
export type WASendableProduct = Omit<proto.Message.ProductMessage.IProductSnapshot, 'productImage'> & {
    productImage: WAMediaUpload;
};
export type AnyRegularMessageContent = (({
    text: string;
    linkPreview?: WAUrlInfo | null;
} & Mentionable & Contextable & Editable) | AnyMediaMessageContent | {
    event: EventMessageOptions;
} | ({
    poll: PollMessageOptions;
} & Mentionable & Contextable & Editable) | ({
    album: AlbumMessageOptions;
} & Contextable & Mentionable) | {
    contacts: {
        displayName?: string;
        contacts: proto.Message.IContactMessage[];
    };
} | {
    location: WALocationMessage;
} | {
    react: proto.Message.IReactionMessage;
} | {
    buttonReply: ButtonReplyInfo;
    type: 'template' | 'plain';
} | {
    groupInvite: GroupInviteInfo;
} | ButtonsMessageContent | TemplateMessageContent | ListMessageContent | InteractiveMessageContent | ({
    /** Answer a native flow with an `interactiveResponseMessage` */
    nativeFlowResponse: NativeFlowResponseOptions;
} & Contextable) | {
    listReply: Omit<proto.Message.IListResponseMessage, 'contextInfo'>;
} | {
    pin: WAMessageKey;
    type: proto.PinInChat.Type;
    /**
     * 24 hours, 7 days, 30 days
     */
    time?: 86400 | 604800 | 2592000;
} | {
    product: WASendableProduct;
    businessOwnerJid?: string;
    body?: string;
    footer?: string;
} | SharePhoneNumber | RequestPhoneNumber) & ViewOnce & AssociableMessage;
export type AnyMessageContent = (AnyRegularMessageContent & Partial<KelvdraContentExtras>) | KelvdraMessageContent | ({
    forward: WAMessage;
    force?: boolean;
} & AssociableMessage) | {
    /** Delete your message or anyone's message in a group (admin required) */
    delete: WAMessageKey;
} | {
    disappearingMessagesInChat: boolean | number;
} | {
    limitSharing: boolean;
};
export type GroupMetadataParticipants = Pick<GroupMetadata, 'participants'>;
type MinimalRelayOptions = {
    /** override the message ID with a custom provided string */
    messageId?: string;
    /** should we use group metadata cache, or fetch afresh from the server; default assumed to be "true" */
    useCachedGroupMetadata?: boolean;
    /** Mark a newsletter post as subscriber-only. Omit for ordinary posts. */
    newsletterSubscriberOnly?: boolean;
};
export type MessageRelayOptions = MinimalRelayOptions & {
    /** only send to a specific participant; used when a message decryption fails for a single user */
    participant?: {
        jid: string;
        count: number;
    };
    /** additional attributes to add to the WA binary node */
    additionalAttributes?: {
        [_: string]: string;
    };
    additionalNodes?: BinaryNode[];
    /** should we use the devices cache, or fetch afresh from the server; default assumed to be "true" */
    useUserDevicesCache?: boolean;
    /** jid list of participants for status@broadcast */
    statusJidList?: string[];
    /** mark the stanza as a group status (`<meta is_group_status="true">`); the jid must be a group */
    groupStatus?: boolean;
};
/** options for `sock.sendGroupHistory` */
export type SendGroupHistoryOptions = {
    /**
     * send the MessageHistoryNotice to the whole group after the bundle is acknowledged,
     * so other members know these receivers already got the history (default true, as WA Web)
     */
    sendNotice?: boolean;
    /** maximum number of messages in the bundle (default and WA Web limit: 100; larger values are capped) */
    limit?: number;
    /** only share messages newer than this many seconds (default and WA Web limit: 30 days; larger values are capped) */
    timeLimitSeconds?: number;
    /** timeout for the bundle upload */
    mediaUploadTimeoutMs?: number;
    /**
     * messages currently pinned in the group, most recently pinned first. A pin older than the
     * time window goes in as an out-of-window pin, as WA Web does (text-like messages only).
     */
    pinnedMessages?: WAMessage[];
    /**
     * comments on the shared messages, sent in the bundle's `commentMessages` (WA Web does not fill this yet).
     * Comments whose `commentMetadata.commentParentKey` is not a bundled message are left out.
     */
    commentMessages?: WAMessage[];
    /** the chat theme message, sent as the bundle's `themeMessage` (WA Web does not fill this yet) */
    themeMessage?: WAMessage;
    /**
     * options added to shared polls: messages with `pollAddOption` and a
     * `messageContextInfo.messageAssociation.parentMessageKey` pointing at the poll.
     * They go into the bundle's poll add-option lists.
     */
    pollAddOptionMessages?: WAMessage[];
};
/** result of `sock.sendGroupHistory` */
export type SendGroupHistoryResult = {
    /** the MessageHistoryBundle message, sent only to the receivers and my other devices */
    bundle: WAMessage;
    /** the MessageHistoryNotice message sent to the group, unless `sendNotice` was false or it failed */
    notice?: WAMessage;
    /**
     * set when the server accepted the bundle but relaying the notice failed. Only errors seen
     * while relaying are reported; the notice's own server ack is not awaited
     */
    noticeError?: Error;
    /**
     * keys of the in-window messages that went into the bundle, newest first. Out-of-window pins,
     * comments, the theme and poll add-option messages are not listed.
     */
    sharedMessageKeys: WAMessageKey[];
};
export type MiscMessageGenerationOptions = MinimalRelayOptions & {
    /** optional, if you want to manually set the timestamp of the message */
    timestamp?: Date;
    /** the message you want to quote */
    quoted?: WAMessage;
    /** disappearing messages settings */
    ephemeralExpiration?: number | string;
    /**
     * timeout for media upload to WA server.
     * On Node.js it is how long an upload may go without network activity before the next host is tried
     * (default 60 seconds, 0 turns it off). On other runtimes it is the total time allowed (no default).
     */
    mediaUploadTimeoutMs?: number;
    /** jid list of participants for status@broadcast */
    statusJidList?: string[];
    /** backgroundcolor for status */
    backgroundColor?: string;
    /** font type for status */
    font?: number;
    /** if it is broadcast */
    broadcast?: boolean;
    /**
     * Send to a group as a group status. Posts are wrapped in `groupStatusMessageV2`; reactions and
     * deletes that target a group status are sent unwrapped with the group status meta flag.
     */
    groupStatus?: boolean;
    /**
     * Users or groups to mention in a status sent to `status@broadcast` (at most 5). Each target
     * also gets a mention notice. Include the people who should see the status in `statusJidList`.
     */
    statusMentions?: string[];
};
export type MessageGenerationOptionsFromContent = MiscMessageGenerationOptions & {
    userJid: string;
};
export type WAMediaUploadFunction = (encFilePath: string, opts: {
    fileEncSha256B64: string;
    mediaType: MediaType;
    timeoutMs?: number;
    newsletter?: boolean;
}) => Promise<{
    mediaUrl: string;
    directPath: string;
    meta_hmac?: string;
    ts?: number;
    fbid?: number;
    handle?: string;
}>;
export type MediaGenerationOptions = {
    logger?: ILogger;
    mediaTypeOverride?: MediaType;
    upload: WAMediaUploadFunction;
    /** cache media so it does not have to be uploaded again */
    mediaCache?: CacheStore;
    mediaUploadTimeoutMs?: number;
    options?: RequestInit;
    backgroundColor?: string;
    font?: number;
};
export type MessageContentGenerationOptions = MediaGenerationOptions & {
    getUrlInfo?: (text: string) => Promise<WAUrlInfo | undefined>;
    getProfilePicUrl?: (jid: string, type: 'image' | 'preview') => Promise<string | undefined>;
    getCallLink?: (type: 'audio' | 'video', event?: {
        startTime: number;
    }) => Promise<string | undefined>;
    jid?: string;
};
export type MessageGenerationOptions = MessageContentGenerationOptions & MessageGenerationOptionsFromContent;
/**
 * Type of message upsert
 * 1. notify => notify the user, this message was just received
 * 2. append => append the message to the chat history, no notification required
 */
export type MessageUpsertType = 'append' | 'notify';
export type MessageUserReceipt = proto.IUserReceipt;
export type WAMessageUpdate = {
    update: Partial<WAMessage>;
    key: WAMessageKey;
};
export type WAMessageCursor = {
    before: WAMessageKey | undefined;
} | {
    after: WAMessageKey | undefined;
};
export type MessageUserReceiptUpdate = {
    key: WAMessageKey;
    receipt: MessageUserReceipt;
};
export type MediaDecryptionKeyInfo = {
    iv: Uint8Array;
    cipherKey: Uint8Array;
    macKey?: Uint8Array;
};
export type MinimalMessage = Pick<WAMessage, 'key' | 'messageTimestamp'>;
// ===== Ditambahkan dari @kelvdra/baileys =====
export interface Carousel {
    image?: WAMediaUpload
    video?: WAMediaUpload
    product?: WASendableProduct
    title?: string
    body?: string
    footer?: string
    buttons?: proto.Message.InteractiveMessage.NativeFlowMessage.NativeFlowButton[]
}
export type MessageMusic = {
    /** audio sendiri (url/Buffer). Foto akan digabung dengan audio ini menjadi video */
    audio?: WAMediaUpload
    /** ID lagu di katalog musik WhatsApp (wajib jika tanpa `audio`) */
    songId?: string
    /** ID media konten musik di WhatsApp (wajib jika tanpa `audio`) */
    musicContentMediaId?: string
    title?: string
    author?: string
    artworkDirectPath?: string
    /** base64 string atau Buffer */
    artworkSha256?: string | Uint8Array
    artworkEncSha256?: string | Uint8Array
    artworkMediaKey?: string | Uint8Array
    countryBlocklist?: string | Uint8Array
    artistAttribution?: string
    isExplicit?: boolean
    /** mulai dari detik ke berapa di lagu (ms), default 0 */
    musicSongStartTimeInMs?: number | string
    startTimeMs?: number
    derivedContentStartTimeInMs?: number | string
    /** durasi potongan lagu (ms), default 30000 */
    overlapDurationInMs?: number | string
    durationMs?: number
    /** posisi stiker musik di media, skala 0..1 (default tengah) */
    x?: number
    y?: number
    width?: number
    height?: number
}
type Musicable = {
    /** tempel stiker musik pada image / video */
    music?: MessageMusic
}
type ViewOnceExt = {
    /** bungkus di viewOnceMessageV2 */
    viewOnceV2?: boolean;
    /** bungkus di viewOnceMessageV2Extension (bentuk yang dipakai klien untuk view once teks) */
    viewOnceV2Extension?: boolean;
};
type SecureMetaServiceLabelable = {
    /** tampilkan label "This business uses a secure service from Meta to manage this chat" (node <biz> di stanza) */
    secureMetaServiceLabel?: boolean
}
type Buttonable = {
    /** add buttons to the message  */
    buttons?: proto.Message.ButtonsMessage.IButton[]
}

type Templatable = {
    /** add buttons to the message (conflicts with normal buttons)*/
    templateButtons?: proto.IHydratedTemplateButton[]
    footer?: string
}

type Interactiveable = {
   /** add buttons to the message (conflicts with normal buttons)*/
   interactiveButtons?: proto.Message.InteractiveMessage.NativeFlowMessage.INativeFlowButton[]
   title?: string
   subtitle?: string
   footer?: string
   hasMediaAttachment?: boolean
   /** native flow buttons; each item is a shortcut ({ text, id | copy | url | call | sections }) or a raw { name, buttonParamsJson } */
   nativeFlow?: (NativeFlowShortcutButton | proto.Message.InteractiveMessage.NativeFlowMessage.INativeFlowButton)[] | { buttons: (NativeFlowShortcutButton | proto.Message.InteractiveMessage.NativeFlowMessage.INativeFlowButton)[] }
   /** label of the button that opens the bottom sheet listing the nativeFlow buttons */
   optionText?: string
   /** heading shown inside that bottom sheet */
   optionTitle?: string
   /** limited time offer banner */
   offerText?: string
   offerUrl?: string
   offerCode?: string
   offerExpiration?: number
   /** overrides nativeFlowMessage.name (default 'mixed') */
   flowName?: string
   /** A2UI / Bloks card. Keep `fallback` byte-identical to `text` */
   bloksWidget?: proto.Message.InteractiveMessage.IBloksWidget | { type: string, uuid?: string, fallback?: string, data?: string }
}

type NativeFlowShortcutButton = {
   text?: string
   buttonText?: string
   icon?: string
   id?: string
   copy?: string
   url?: string
   useWebview?: boolean
   call?: string
   sections?: { title?: string, rows?: { title?: string, description?: string, id?: string }[] }[]
}

type Shopable = {
   shop?: proto.Message.InteractiveMessage.ShopMessage
   title?: string
   subtitle?: string
   footer?: string
   hasMediaAttachment?: boolean
}

type Collectionable = {
   collection?: proto.Message.InteractiveMessage.CollectionMessage
   title?: string
   subtitle?: string
   footer?: string
   hasMediaAttachment?: boolean
}

type Listable = {
    /** Sections of the List */
    sections?: proto.Message.ListMessage.ISection[]
    /** Title of a List Message only */
    title?: string
    /** Text of the button on the list (required) */
    buttonText?: string
    /** ListType of a List Message only */
    listType?: proto.Message.ListMessage.ListType
}

type Cardsable = {
    cards?: Carousel[]
    title?: string
    subtitle?: string
    footer?: string
}

/**
 * Tipe-tipe di bawah dirujuk oleh AnyRegularMessageContent tetapi sebelumnya tidak pernah didefinisikan
 * (di consumer dengan skipLibCheck jatuh diam-diam menjadi `any`). Bentuk diturunkan dari generateWAMessageContent;
 * yang tidak punya cabang runtime di sana dibiarkan longgar.
 */
/** `pin` = key pesan yang disematkan; field `type` (PinInChat.Type) dan `time` (detik) ada di level konten. */
export type PinInfo = WAMessageKey;
export type KeepInfo = WAMessageKey;
export type CallCreationInfo = Record<string, any>;
export type WAEventMessage = {
    name: string;
    description?: string;
    startDate: Date;
    endDate?: Date;
    location?: proto.Message.ILocationMessage;
    /** menambahkan joinLink panggilan (butuh getCallLink pada options) */
    call?: 'audio' | 'video';
    isCancelled?: boolean;
    isScheduleCall?: boolean;
    extraGuestsAllowed?: boolean;
    messageSecret?: Uint8Array;
};
export type AdminInviteInfo = Record<string, any>;
export type PaymentInfo = {
    /** default 'IDR' */
    currency?: string;
    offset?: number;
    amount?: number;
    expiry?: number;
    /** default '0@s.whatsapp.net' */
    from?: string;
    note?: string;
    image?: {
        placeholderArgb?: number;
        textArgb?: number;
        subtextArgb?: number;
    };
};
export type PollResultOptions = Record<string, any>;
export type WAOrderMessage = Record<string, any>;
export type StickerPack = {
    /** 1..120 sticker; butuh `sharp` atau `jimp` terpasang */
    stickers: any[];
    cover?: any;
    name: string;
    publisher?: string;
    packId?: string;
    description?: string;
};
/** Added from @kelvdra/baileys: jenis konten yang di-route ke `hydra` oleh `sendMessage`. */
export type KelvdraMessageContent = {
    /** Order dari katalog (dikirim langsung oleh handleOrderMessage). */
    orderMessage: {
        /** URL (diunduh) atau Buffer */
        thumbnail?: string | Buffer;
        itemCount?: number;
        message?: string;
        orderTitle?: string;
        totalAmount1000?: number;
        totalCurrencyCode?: string;
        /** Default: ID acak. Sebelumnya di-hardcode. */
        orderId?: string;
        sellerJid?: string;
        token?: string;
        status?: string;
        surface?: string;
        [key: string]: any;
    };
} | {
    /** Kartu order + tombol "Review and pay" (cta_url) + salin kode bayar. Pembayaran diproses gateway Anda. */
    orderPay: {
        orderId?: string;
        title?: string;
        items: Array<{ name: string; qty?: number; price: number }>;
        currency?: string;
        thumbnail?: string | Buffer;
        /** Link halaman bayar (QRIS/Midtrans/Xendit/dll). Wajib salah satu dari paymentUrl / paymentCode. */
        paymentUrl?: string;
        paymentCode?: string;
        paymentCodeLabel?: string;
        buttonText?: string;
        note?: string;
        footer?: string;
        extraButtons?: Array<{ name: string; buttonParamsJson: string }>;
    };
} | {
    /** Status grup (groupStatusMessageV2). Hanya untuk jid grup. Audio otomatis ptt kecuali `ptt: false`. */
    groupStatus: {
        image?: WAMediaUpload;
        video?: WAMediaUpload;
        audio?: WAMediaUpload;
        text?: string;
        caption?: string;
        ptt?: boolean;
        [key: string]: any;
    };
} | {
    requestPaymentMessage: Record<string, any>;
} | {
    productMessage: Record<string, any>;
} | {
    interactiveButtons: Record<string, any> | any[];
} | {
    interactiveMessage: Record<string, any>;
} | {
    albumMessage: Record<string, any>;
} | {
    eventMessage: Record<string, any>;
} | {
    pollResultMessage: Record<string, any>;
} | {
    carouselMessage: Record<string, any>;
} | {
    carousel: Record<string, any>;
} | {
    /** Status mention (versi hydra; belum di-route dari sendMessage, pakai sendStatusMentions). */
    statusMentionMessage: {
        image?: WAMediaUpload;
        video?: WAMediaUpload;
        caption?: string;
        mentions?: string | string[];
    };
} | {
    aiRich: Record<string, any>;
} | {
    AIRich: Record<string, any>;
};

/** Opsi tambahan @kelvdra/baileys yang boleh ditempel pada konten pesan biasa (teks/media/poll/dll). */
export type KelvdraContentExtras = Buttonable & Templatable & Interactiveable & Shopable & Collectionable & Cardsable & Listable & ViewOnceExt & Musicable & SecureMetaServiceLabelable & AlbumAssociable & {
    /** Attach an ad-style card (contextInfo.externalAdReply) to any outgoing message. */
    externalAdReply?: {
        title?: string
        body?: string
        mediaType?: number
        thumbnail?: Buffer
        thumbnailUrl?: string
        mediaUrl?: string
        sourceUrl?: string
        url?: string
        largeThumbnail?: boolean
        showAdAttribution?: boolean
    }
    /** builds a big "rich link" card (extendedTextMessage) from a url */
    richLink?: {
        url: string
        text?: string
        title?: string
        description?: string
        image?: WAMediaUpload
        large?: boolean
        thumbnailWidth?: number
        previewType?: number
    }
};
type AlbumAssociable = {
    /** key of the parent albumMessage to associate this media with */
    albumParentKey?: WAMessageKey;
};
