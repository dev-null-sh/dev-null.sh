/**
 * How many guilds the search shows, after the developers and organizations.
 */
export const guildSearchLimit = 3;

/**
 * The term to look guilds up by, or an empty one when the search shouldn't find guilds: for guests and users without
 * guilds, and for an "@" search, which is for developers. A leading "#" is how guilds are written, so it is dropped.
 */
export function guildSearchTerm(term: string, guildsEnabled: boolean): string {
    const trimmed = term.trim();

    if (!guildsEnabled || trimmed.startsWith('@')) {
        return '';
    }

    return trimmed.replace(/^#/u, '').trim().toLowerCase();
}
