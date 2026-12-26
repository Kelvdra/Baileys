/* @kelvdra/baileys distribution.
 *
 * Fitur yang dikonsepkan dari zapo-js 1.13.0 (https://github.com/vinikjkkj/zapo-js, MIT, (c) vinikjkkj).
 * Kode ditulis ulang untuk gaya Baileys; yang diambil hanyalah doc-id MEX, bentuk variabel, dan bentuk IQ.
 * Belum diuji ke server WhatsApp asli.
 */
import { Boom } from '@hapi/boom';
import { executeWMexQuery } from '../Socket/mex.js';

export const ZapoMexIds = {
    REACHOUT_TIMELOCK: '23983697327930364',
    NEW_CHAT_MESSAGE_CAPPING: '27910975521856601',
    TRANSFER_COMMUNITY_OWNERSHIP: '29643783178598899',
    SUBGROUP_SUGGESTIONS: '23972005349071865',
    GROUP_SUSPENSION_APPEAL: '25946115325088226',
    GROUP_IS_INTERNAL: '34119218944390847',
    GROUP_UPDATE_PROPERTY: '9418211574894172'
};

const str = (v) => (typeof v === 'string' ? v : undefined);
const num = (v) => {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v !== '' && Number.isFinite(Number(v))) return Number(v);
    return undefined;
};

export const parseReachoutTimelock = (data) => {
    const root = data?.xwa2_fetch_account_reachout_timelock;
    return {
        isActive: root?.is_active === true,
        enforcementType: str(root?.enforcement_type),
        enforcementEndsAt: num(root?.time_enforcement_ends)
    };
};

export const parseMessageCapping = (data) => {
    const root = data?.xwa2_message_capping_info;
    return {
        totalQuota: num(root?.total_quota),
        usedQuota: num(root?.used_quota),
        cycleStartAt: num(root?.cycle_start_timestamp),
        cycleEndAt: num(root?.cycle_end_timestamp),
        serverSentAt: num(root?.server_sent_timestamp),
        oteStatus: str(root?.ote_status),
        mvStatus: str(root?.mv_status),
        cappingStatus: str(root?.capping_status)
    };
};

export const parseSubgroupSuggestions = (data) => {
    const edges = data?.xwa2_group_query_by_id?.sub_group_suggestions?.edges ?? [];
    const out = [];
    for (const edge of edges) {
        const node = edge?.node;
        if (!node?.id) continue;
        out.push({
            jid: node.id,
            subject: node.subject?.value ?? null,
            description: node.description?.value ?? null,
            creator: node.creator?.id ?? null,
            creationTime: num(node.creation_time),
            participantCount: node.total_participants_count ?? null,
            isExistingGroup: node.is_existing_group === true,
            hiddenGroup: node.hidden_group === true
        });
    }
    return out;
};

export const parseSuspensionAppeal = (data) => {
    const root = data?.wa_create_group_suspension_appeal;
    const responseCode = str(root?.response_code);
    return {
        success: responseCode === 'SUCCESS' || responseCode === 'APPEAL_ALREADY_EXISTS',
        responseCode,
        errorMessage: str(root?.error_message),
        appealCreationTime: num(root?.appeal_creation_time)
    };
};

export const makeZapoExtras = (sock) => {
    const mex = (variables, id) => executeWMexQuery(variables, id, undefined, sock.query, sock.generateMessageTag);

    return {
        /** Status batas "reachout" akun (apakah akun sedang dibatasi mengirim ke kontak baru). */
        getReachoutTimelock: async () => parseReachoutTimelock(await mex({}, ZapoMexIds.REACHOUT_TIMELOCK)),

        /** Kuota pesan ke chat baru per siklus. */
        getNewChatMessageCapping: async (type = 'INDIVIDUAL_NEW_CHAT_THREAD') =>
            parseMessageCapping(await mex({ input: { type } }, ZapoMexIds.NEW_CHAT_MESSAGE_CAPPING)),

        /**
         * Atur siapa yang boleh membagikan link grup: 'admin_link' | 'all_member_link'.
         * Jalur utama: MEX UpdateGroupProperty (sama seperti groupMemberShareHistoryMode).
         * Cadangan: IQ w:g2 <member_link_mode> (bentuk dari zapo-js), dengan timeout pendek.
         */
        groupMemberLinkMode: async (jid, mode) => {
            if (mode !== 'admin_link' && mode !== 'all_member_link') {
                throw new Boom(`invalid member link mode: ${mode}`, { statusCode: 400 });
            }
            let mexError;
            try {
                const result = await executeWMexQuery({
                    group_id: jid,
                    update: { member_link_mode: mode === 'admin_link' ? 'ADMIN_LINK' : 'ALL_MEMBER_LINK' }
                }, ZapoMexIds.GROUP_UPDATE_PROPERTY, 'xwa2_group_update_property', sock.query, sock.generateMessageTag);
                if (result?.state && result.state !== 'ACTIVE') {
                    throw new Boom(`group property update failed, group is in ${result.state} state`, { statusCode: 405, data: result });
                }
                return;
            } catch (err) {
                mexError = err;
            }
            try {
                await sock.query({
                    tag: 'iq',
                    attrs: { type: 'set', xmlns: 'w:g2', to: jid },
                    content: [{ tag: 'member_link_mode', attrs: {}, content: mode }]
                }, 15000);
            } catch (iqError) {
                throw new Boom(`member link mode gagal. MEX: ${mexError?.message}; IQ: ${iqError?.message}`, {
                    statusCode: mexError?.output?.statusCode || 500,
                    data: { mex: mexError?.data, iq: iqError?.message }
                });
            }
        },

        /** Pindahkan kepemilikan (super admin) komunitas ke JID lain. */
        communityTransferOwnership: async (communityJid, newOwnerJid) => {
            await mex({
                input: {
                    group_id: communityJid,
                    role_updates: [{ new_role: 'SUPERADMIN_MEMBER', user_jid: newOwnerJid }]
                }
            }, ZapoMexIds.TRANSFER_COMMUNITY_OWNERSHIP);
            return true;
        },

        /** Saran subgrup untuk komunitas. */
        communityFetchSubgroupSuggestions: async (communityJid, hintSubgroupJid) =>
            parseSubgroupSuggestions(await mex({
                group_id: communityJid,
                query_context: 'INTERACTIVE',
                sub_group_hint_id: hintSubgroupJid
            }, ZapoMexIds.SUBGROUP_SUGGESTIONS)),

        /** Ajukan banding untuk grup yang disuspend. `groupJid` boleh dengan atau tanpa @g.us. */
        groupSubmitSuspensionAppeal: async (groupJid, options = {}) =>
            parseSuspensionAppeal(await mex({
                input: {
                    group_jid: String(groupJid).split('@')[0],
                    appeal_reason: options.reason ?? undefined,
                    debug_info: options.debugInfo ?? '{}'
                }
            }, ZapoMexIds.GROUP_SUSPENSION_APPEAL)),

        /**
         * Kunci / buka kunci chat (Chat Lock). Saat mengunci, chat otomatis di-unpin dan di-unarchive dulu
         * (perilaku zapo-js); matikan dengan { clearPinArchive: false }.
         */
        chatLock: async (jid, locked = true, options = {}) => {
            if (locked && options.clearPinArchive !== false) {
                await sock.chatModify({ pin: false }, jid);
                await sock.chatModify({ archive: false, lastMessages: [] }, jid);
            }
            await sock.chatModify({ lock: !!locked }, jid);
        },

        /** Bisukan / aktifkan status (story) milik satu user. */
        userStatusMute: async (userJid, muted = true) => {
            if (String(userJid).endsWith('@g.us') || String(userJid).endsWith('@broadcast')) {
                throw new Boom('userStatusMute requires a user jid', { statusCode: 400 });
            }
            await sock.chatModify({ userStatusMute: !!muted }, userJid);
        },

        /** Apakah grup ini grup internal WhatsApp. */
        groupIsInternal: async (groupJid) =>
            (await mex({ id: groupJid }, ZapoMexIds.GROUP_IS_INTERNAL))?.xwa2_group_query_by_id?.properties?.internal === true
    };
};
