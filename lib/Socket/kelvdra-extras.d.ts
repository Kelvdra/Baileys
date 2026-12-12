import type { WAMediaUpload, WAMessage, AnyMessageContent, MiscMessageGenerationOptions } from '../Types/index.js';
/**
 * Method tambahan @kelvdra/baileys di atas socket Baileys 7.2.0 (digabung ke tipe WASocket di lib/index.d.ts).
 * Signature yang tidak punya tipe ketat sengaja dibuat longgar (any) agar tidak menyesatkan.
 */
export interface KelvdraSocketExtras {
    /** handler hydra: payment, product, carousel, album, order, sticker pack, group status, AIRich, dll. */
    kelvdra: any;
    sendStatusMentions: (content: any, jids?: string[]) => Promise<WAMessage | undefined>;
    sendAlbumMessage: (jid: string, medias: any[], options?: MiscMessageGenerationOptions) => Promise<any>;
    sendAIRich: (jid: string, content: any, options?: any) => Promise<any>;
    sendHTML: (jid: string, html: string | Buffer, options?: any) => Promise<any>;
    setThemeGroup: (jid: string, content: any, options?: any) => Promise<WAMessage | undefined>;
    setThemGroup: KelvdraSocketExtras['setThemeGroup'];
    setTgemGroup: KelvdraSocketExtras['setThemeGroup'];
    getPrivacyTokens: (jids: string[], timestamp?: number) => Promise<any>;
    checkAccountHealth: (jid: string) => Promise<any>;
    getAdminStatus: (groupJid: string, senderJid: string) => Promise<{ isAdmin: boolean; isBotAdmin: boolean }>;
    getMmgUrl: (...args: any[]) => Promise<any>;
    getMmgImageUrls: (...args: any[]) => Promise<any>;
    sendImageHd: (jid: string, image: WAMediaUpload, content?: AnyMessageContent, options?: any) => Promise<any>;
    sendCustomPresence: (jid: string, options?: any) => Promise<void>;
    stopPresence: (jid?: string) => Promise<void>;
    getRealJid: (jid: string) => Promise<string>;
    getLidForJid: (jid: string) => Promise<string | undefined>;
    sendNewsletterStatus: (...args: any[]) => Promise<any>;
    sendNewsletterStatusReaction: (...args: any[]) => Promise<any>;
    revokeNewsletterStatus: (...args: any[]) => Promise<any>;
    getNewsletterStatuses: (...args: any[]) => Promise<any>;
    getNewsletterStatusUpdates: (...args: any[]) => Promise<any>;
    cekIDSaluran: (...args: any[]) => Promise<any>;
    newsletterAcceptAdminInvite: (...args: any[]) => Promise<any>;
    newsletterAction: (...args: any[]) => Promise<any>;
    newsletterAdminInfo: (...args: any[]) => Promise<any>;
    newsletterAppealReport: (...args: any[]) => Promise<any>;
    newsletterCanPostStatus: (...args: any[]) => Promise<any>;
    newsletterCreateAdminInvite: (...args: any[]) => Promise<any>;
    newsletterDirectoryCategories: (...args: any[]) => Promise<any>;
    newsletterDirectoryList: (...args: any[]) => Promise<any>;
    newsletterDirectorySearch: (...args: any[]) => Promise<any>;
    newsletterEnforcements: (...args: any[]) => Promise<any>;
    newsletterFetchAllSubscribe: (...args: any[]) => Promise<any>;
    newsletterFetchMessageUpdates: (...args: any[]) => Promise<any>;
    newsletterFollowers: (...args: any[]) => Promise<any>;
    newsletterInsights: (...args: any[]) => Promise<any>;
    newsletterLabelAiContent: (...args: any[]) => Promise<any>;
    newsletterLabelPaidPartnership: (...args: any[]) => Promise<any>;
    newsletterMultipleFollow: (...args: any[]) => Promise<any>;
    newsletterMyAddOns: (...args: any[]) => Promise<any>;
    newsletterPendingAdminInvites: (...args: any[]) => Promise<any>;
    newsletterPinMessages: (...args: any[]) => Promise<any>;
    newsletterPollVoters: (...args: any[]) => Promise<any>;
    newsletterQuestionResponseState: (...args: any[]) => Promise<any>;
    newsletterQuestionResponses: (...args: any[]) => Promise<any>;
    newsletterReactionSenders: (...args: any[]) => Promise<any>;
    newsletterRecommended: (...args: any[]) => Promise<any>;
    newsletterReports: (...args: any[]) => Promise<any>;
    newsletterRevokeAdminInvite: (...args: any[]) => Promise<any>;
    newsletterSendPollVote: (...args: any[]) => Promise<any>;
    newsletterSimilar: (...args: any[]) => Promise<any>;
    newsletterStatusMyAddOns: (...args: any[]) => Promise<any>;
    newsletterUnpinMessages: (...args: any[]) => Promise<any>;
    newsletterUpdateReactions: (...args: any[]) => Promise<any>;
}
