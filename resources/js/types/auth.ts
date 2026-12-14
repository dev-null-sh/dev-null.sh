import type { Embed, OrganizationAuthor } from '@/types/commit';
import type { RemotesFrom } from '@/types/conversation';
import type { Log } from '@/types/log';

/**
 * A lane from the palette, or a custom hex color.
 */
export type Lane = number | string;

/**
 * The providers a stream can be on, mirroring the backend's live URL validation.
 */
export type LivePlatform = 'youtube' | 'twitch';

/**
 * A user's `live` while they stream, from the `LiveStream` DTO. `embed` is the provider's own player, null whenever
 * embeds are off or the provider is not allowed, and the stream then only links out. `ends_at` is set wherever the
 * page shows the stream, so it stops showing once the stream runs out.
 */
export type LiveStream = {
    url: string;
    thumbnail_url: string;
    platform: LivePlatform;
    ends_at?: string | null;
    embed: Embed | null;
};

/**
 * The newest approved top-level commit of someone who is live, with its body cut to 280 characters.
 */
export type LiveCommit = {
    id: string;
    body: string;
    created_at: string;
};

export type User = {
    id: string;
    handle: string;
    name: string;
    avatar_url: string | null;
    bio: string | null;
    location: string | null;
    website: string | null;
    company: string | null;
    has_sponsors_listing: boolean;
    has_github_account: boolean;
    lane: Lane;
    timezone: string | null;
    show_local_time: boolean;
    /**
     * Only set while the user is streaming.
     */
    live?: LiveStream | null;
    created_at: string;
    updated_at: string;
};

export type Profile = User & {
    commits_count: number;
    followers_count: number;
    following_count: number;
};

/**
 * Commits and profiles are public, so guests browse them too, without a user or a log.
 */
export type Auth = {
    user: Profile | null;
    bioProfiles: Record<string, string>;
    /**
     * The organizations the user is a member of, whose commits are theirs too.
     */
    organizations: OrganizationAuthor[];
    isAdmin: boolean;
    automaticTranslation: boolean;
    /**
     * The language the reader reads translations in, saved or from the browser.
     */
    translationLanguage?: string;
    mustReadCommitRules: boolean;
    termsToAccept: string | null;
    log: Log | null;
    unreadNotificationsCount: number;
    unreadMessagesCount: number;
    remotes: {
        from: RemotesFrom;
        pull_receipts: boolean;
        requests: boolean;
        everyone: boolean;
    } | null;
    pasteis: { remaining: number; day: string } | null;
};

/**
 * Someone you follow who is live, as the shared `liveFollowing` lists them: soonest-ending first, with their newest
 * commit.
 */
export type LiveFollowed = User & {
    live: LiveStream;
    latest_commit: LiveCommit | null;
};

export type SuggestedUser = User & {
    followed_by_following_count: number;
    followers_count: number;
    follows_you: boolean;
};
