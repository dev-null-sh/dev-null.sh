import { Link, usePage } from '@inertiajs/react';
import { Root as TooltipRoot } from '@radix-ui/react-tooltip';
import { Fragment } from 'react';
import type { ReactNode, SVGAttributes } from 'react';
import CommitController from '@/actions/App/Http/Controllers/CommitController';
import { show as showGuild } from '@/actions/App/Http/Controllers/GuildController';
import SearchController from '@/actions/App/Http/Controllers/SearchController';
import { show as showProfile } from '@/actions/App/Http/Controllers/UserController';
import AppLogoIcon from '@/components/app-logo-icon';
import AppWordmark from '@/components/app-wordmark';
import { CertificateText } from '@/components/certificate-text';
import { CodebergIcon } from '@/components/codeberg-icon';
import { GitHubIcon } from '@/components/github-icon';
import { GitLabIcon } from '@/components/gitlab-icon';
import { GuildIcon } from '@/components/guild-icon';
import { TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { UserPreview } from '@/components/user-preview';
import { typedProse, withoutCode } from '@/lib/code';
import type { Color } from '@/lib/colors';
import { colorsIn } from '@/lib/colors';
import flagNames from '@/lib/flag-names.json';
import { hashtagPattern } from '@/lib/hashtags';
import { mentionPattern } from '@/lib/mentions';
import { pasteisParts } from '@/lib/pasteis';
import {
    hrefFor,
    shortenUrl,
    urlPattern,
    withoutTrailingPunctuation,
} from '@/lib/urls';
import { cn, shortHash } from '@/lib/utils';
import { show } from '@/routes/mention';
import { show as showOrganizationMention } from '@/routes/organization-mention';
import type { BodySegment, Commit } from '@/types';
import type { GuildBadge, GuildMentions } from '@/types/guild';

// A link to a commit on dev/null itself, nothing after its id, so it can show as the author and the commit's hash.
const commitLinkPattern =
    /^https?:\/\/(?:www\.)?dev-null\.sh\/@([A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38})\/commits\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const flagPattern = /\p{Regional_Indicator}{2}/gu;
// Current flag names from https://en.wikipedia.org/wiki/Regional_indicator_symbol
const flagNamesByEmoji = new Map(Object.entries(flagNames));
const gitHubHostPattern = /^(?:www\.)?github\.com$/i;
const gitHubOwnerPattern =
    /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const gitHubRepositoryPattern = /^[A-Za-z0-9._-]{1,100}$/;
const gitHubNumberPattern = /^[1-9][0-9]{0,9}$/;
const gitHubShaPattern = /^[0-9a-f]{7,40}$/i;
// Two refs compared, "base...head" or "base..head", each a branch, a tag or a commit.
const gitHubComparisonPattern =
    /^([A-Za-z0-9_][A-Za-z0-9._/-]*?)(\.{2,3})([A-Za-z0-9_][A-Za-z0-9._/-]*)$/;
const gitHubTagPattern =
    /^[A-Za-z0-9_][A-Za-z0-9._+-]*(?:\/[A-Za-z0-9._+-]+)*$/;
// First path segments that are GitHub's own pages rather than an owner, like "github.com/features/actions".
const gitHubReservedPaths = new Set(
    [
        'about account apps blog codespaces collections contact copilot customer-stories dashboard education enterprise',
        'enterprises events explore features git-guides home issues join login logout marketplace mobile models new',
        'notifications orgs organizations partners premium-support pricing pulls readme resources search security',
        'settings signup site solutions sponsors stars team topics trending users watching',
    ]
        .join(' ')
        .split(' '),
);

type ForgeItem = { kind: string; mark: string };

type ForgeBrand = {
    name: string;
    Icon: (props: SVGAttributes<SVGElement>) => ReactNode;
};

type Forge = ForgeBrand & {
    pattern: RegExp;
    items: Record<string, ForgeItem>;
    reservedPaths: Set<string>;
};

type ForgeDefinition = Omit<Forge, 'pattern' | 'reservedPaths'> & {
    host: string;
    owner: string;
    // First path segments that are the forge's own pages rather than an owner, like "github.com/features/actions".
    reservedPaths: string;
};

// A link to a repository, or to one of its issues or pull requests, nothing after its name or number, so it can show as
// its forge writes it. Item paths are lowercased, and map to what they link to and the mark written before the number.
function defineForge({
    host,
    owner,
    reservedPaths,
    ...forge
}: ForgeDefinition): Forge {
    return {
        ...forge,
        pattern: new RegExp(
            `^https?://(?:www\\.)?${host}/(${owner})/([A-Za-z0-9._-]{1,100})(?:/(${Object.keys(forge.items).join('|')})/([1-9][0-9]{0,9}))?$`,
            'i',
        ),
        reservedPaths: new Set(reservedPaths.trim().split(/\s+/)),
    };
}

const issue: ForgeItem = { kind: 'issue', mark: '#' };
const pullRequest: ForgeItem = { kind: 'pull request', mark: '#' };
// Unlike GitHub, GitLab and Codeberg allow dots and underscores in owners. A GitLab subgroup's project stays a URL.
const ownerPattern = '[A-Za-z0-9][A-Za-z0-9._-]{0,99}';

const gitHub: ForgeBrand = { name: 'GitHub', Icon: GitHubIcon };

// GitHub links are read by gitHubLinkTo, which knows more of them.
const forges = [
    defineForge({
        name: 'GitLab',
        Icon: GitLabIcon,
        host: 'gitlab\\.com',
        owner: ownerPattern,
        items: {
            '-/issues': issue,
            '-/merge_requests': { kind: 'merge request', mark: '!' },
        },
        reservedPaths:
            'admin dashboard explore groups help projects search users',
    }),
    defineForge({
        name: 'Codeberg',
        Icon: CodebergIcon,
        host: 'codeberg\\.org',
        owner: ownerPattern,
        items: { issues: issue, pulls: pullRequest },
        reservedPaths:
            'admin api assets explore issues milestones notifications org pulls repo user',
    }),
];

/**
 * Every link in the prose being typed, in order and once each, as the server finds them for the link card.
 */
export function typedLinks(text: string): string[] {
    const links = new Set<string>();

    for (const prose of typedProse(text)) {
        for (const match of prose.matchAll(urlPattern)) {
            const href = hrefFor(withoutTrailingPunctuation(match[0]));

            if (href !== null) {
                links.add(href);
            }
        }
    }

    return [...links];
}

/**
 * Whether the prose outside code mentions someone, by the same rules that link a mention.
 */
export function hasMention(segments: BodySegment[]): boolean {
    return segments.some(
        (segment) =>
            segment.type === 'text' &&
            segment.text.search(mentionPattern) !== -1,
    );
}

export function typedGuildHandles(text: string): string[] {
    return [
        ...new Set(
            typedProse(text).flatMap((part, index) => {
                const prose = part.replace(
                    index === 0 ? /^> ?|(?<=\n)> ?/g : /(?<=\n)> ?/g,
                    '',
                );
                const ranges = [
                    ...colorsIn(prose, index === 0),
                    ...[...prose.matchAll(urlPattern)].flatMap((match) => {
                        const url = withoutTrailingPunctuation(match[0]);

                        return hrefFor(url) === null
                            ? []
                            : [{ index: match.index, length: url.length }];
                    }),
                ];

                return [...prose.matchAll(hashtagPattern)]
                    .filter(
                        (match) =>
                            !ranges.some(
                                (range) =>
                                    match.index >= range.index &&
                                    match.index < range.index + range.length,
                            ),
                    )
                    .map((match) => match[0].slice(1).toLowerCase());
            }),
        ),
    ];
}

// Like X, the hidden parts of a shortened URL stay in the text, so copying it or a screen reader gets the whole URL.
function ShortenedUrl({ url }: { url: string }) {
    const { hiddenStart, shown, hiddenEnd, cut } = shortenUrl(url);
    const shownCharacters = Array.from(shown);

    return (
        <>
            {hiddenStart && <span className="text-[0px]">{hiddenStart}</span>}
            {cut ? (
                <>
                    {shownCharacters.slice(0, -1).join('')}
                    {/* The ellipsis never wraps onto a line of its own. */}
                    <span className="whitespace-nowrap">
                        {shownCharacters.at(-1)}
                        <span className="text-[0px]">{hiddenEnd}</span>
                        <span aria-hidden="true" className="select-none">
                            …
                        </span>
                    </span>
                </>
            ) : (
                <>
                    {shown}
                    {hiddenEnd && (
                        <span className="text-[0px]">{hiddenEnd}</span>
                    )}
                </>
            )}
        </>
    );
}

// Like a shortened URL, the whole URL stays in the text, so copying it keeps the link.
function CommitLink({
    url,
    handle,
    commit,
    isStatic,
}: {
    url: string;
    handle: string;
    commit: string;
    isStatic: boolean;
}) {
    const hash = shortHash(commit);
    const label = (
        <>
            <span className="text-[0px]">{url}</span>
            <span
                aria-hidden="true"
                className="font-mono text-[0.92em] wrap-anywhere select-none"
            >
                {/* The mark never wraps onto a line of its own. */}
                <span className="whitespace-nowrap text-muted-foreground">
                    <AppLogoIcon className="mr-[0.2em] inline-block size-[1.15em] fill-foreground align-[-0.25em]" />
                    {handle.charAt(0)}
                </span>
                <span className="text-muted-foreground">
                    {handle.slice(1)}/
                </span>
                {hash}
            </span>
        </>
    );

    if (isStatic) {
        return (
            <span title={url} className="text-primary">
                {label}
            </span>
        );
    }

    return (
        <Link
            prefetch
            href={CommitController.show({ profile: handle, commit })}
            title={url}
            aria-label={`@${handle}’s commit ${hash}`}
            className="text-primary hover:underline"
        >
            {label}
        </Link>
    );
}

/**
 * What a forge link points at inside a repository, as its forge writes it after the repository's name ("#42", "!42",
 * "@4fa008f") and as a screen reader reads it ("issue #42", "merge request !42", "commit 4fa008f").
 */
type ForgeLinkItem = { suffix: string; description: string };

type ForgeLinkTarget = {
    forge: ForgeBrand;
    owner: string;
    repository: string | null;
    item: ForgeLinkItem | null;
};

// A commit as GitHub shortens it; any other ref as it is.
function shortRef(ref: string): string {
    return gitHubShaPattern.test(ref) ? ref.slice(0, 7) : ref;
}

const gitHubThreads: Record<string, string> = {
    issues: 'issue',
    pull: 'pull request',
    discussions: 'discussion',
};

// The anchors GitHub gives a comment or a review in an issue, a pull request or a discussion.
const gitHubThreadAnchors: Record<string, [RegExp, string][]> = {
    issues: [[/^#issuecomment-[1-9][0-9]*$/, 'comment']],
    pull: [
        [/^#(?:issuecomment-|discussion_r)[1-9][0-9]*$/, 'comment'],
        [/^#pullrequestreview-[1-9][0-9]*$/, 'review'],
    ],
    discussions: [[/^#discussioncomment-[1-9][0-9]*$/, 'comment']],
};

/**
 * An issue, a pull request or a discussion, or one of their comments or reviews, as GitHub writes it: "#42", or
 * "#42 (comment)".
 */
function gitHubThread(
    kind: string,
    rest: string[],
    hash: string,
): ForgeLinkItem | null {
    const thread = gitHubThreads[kind];

    if (
        thread === undefined ||
        rest.length !== 1 ||
        !gitHubNumberPattern.test(rest[0])
    ) {
        return null;
    }

    const reference = `${thread} #${rest[0]}`;

    if (hash === '') {
        return { suffix: `#${rest[0]}`, description: reference };
    }

    const anchor = gitHubThreadAnchors[kind].find(([pattern]) =>
        pattern.test(hash),
    )?.[1];

    return anchor
        ? {
              suffix: `#${rest[0]} (${anchor})`,
              description: `${anchor} on ${reference}`,
          }
        : null;
}

const gitHubLinesPattern = /^#L([1-9][0-9]*)(?:-L([1-9][0-9]*))?$/;

/**
 * A file, maybe some of its lines, or a folder, by its last name only so it stays short: "TheAlgorithm.php",
 * "TheAlgorithm.php:10-20" or "Services/". The branch or commit it was read at only stays in the URL.
 */
function gitHubFile(
    kind: 'blob' | 'tree',
    path: string[],
    hash: string,
): ForgeLinkItem | null {
    let names: string[];

    try {
        names = path.map((segment) => decodeURIComponent(segment));
    } catch {
        return null;
    }

    const name = names[names.length - 1];
    const full = names.join('/');

    if (kind === 'tree') {
        return hash === ''
            ? { suffix: `:${name}/`, description: `folder ${full}` }
            : null;
    }

    if (hash === '') {
        return { suffix: `:${name}`, description: `file ${full}` };
    }

    const lines = gitHubLinesPattern.exec(hash);

    if (!lines) {
        return null;
    }

    const [, first, last = first] = lines;

    return last === first
        ? {
              suffix: `:${name}:${first}`,
              description: `file ${full}, line ${first}`,
          }
        : {
              suffix: `:${name}:${first}-${last}`,
              description: `file ${full}, lines ${first} to ${last}`,
          };
}

function gitHubItem(path: string[], hash: string): ForgeLinkItem | null {
    const [first, ...rest] = path;
    const kind = first.toLowerCase();

    // Own keys only: a path segment like "constructor" names no thread.
    if (Object.hasOwn(gitHubThreads, kind)) {
        return gitHubThread(kind, rest, hash);
    }

    // After the branch or commit, the path, every segment named.
    if (
        (kind === 'blob' || kind === 'tree') &&
        rest.length >= 2 &&
        rest.every((segment) => segment !== '')
    ) {
        return gitHubFile(kind, rest.slice(1), hash);
    }

    if (hash !== '') {
        return null;
    }

    if (
        kind === 'commit' &&
        rest.length === 1 &&
        gitHubShaPattern.test(rest[0])
    ) {
        const commit = shortRef(rest[0]);

        return { suffix: `@${commit}`, description: `commit ${commit}` };
    }

    const tag = rest.slice(1).join('/');

    if (
        kind === 'releases' &&
        rest[0] === 'tag' &&
        gitHubTagPattern.test(tag)
    ) {
        return { suffix: `@${tag}`, description: `release ${tag}` };
    }

    const comparison =
        kind === 'compare'
            ? gitHubComparisonPattern.exec(rest.join('/'))
            : null;

    if (comparison && !comparison[3].includes('..')) {
        const refs = `${shortRef(comparison[1])}${comparison[2]}${shortRef(comparison[3])}`;

        return { suffix: `@${refs}`, description: `comparison ${refs}` };
    }

    return null;
}

/**
 * A link to a GitHub profile or organization, to a repository, or to an issue, a pull request, a discussion, a commit,
 * a comparison, a release, a file or a folder in it, nothing after them but a comment's or some lines' anchor, so it
 * can show as GitHub writes it.
 */
function gitHubLinkTo(href: string): ForgeLinkTarget | null {
    let url: URL;

    try {
        url = new URL(href);
    } catch {
        return null;
    }

    const segments = url.pathname.slice(1).split('/');

    if (
        !gitHubHostPattern.test(url.hostname) ||
        url.username !== '' ||
        url.password !== '' ||
        url.port !== '' ||
        url.search !== ''
    ) {
        return null;
    }

    // An organization's own page names it like its profile does.
    const [owner, repository, ...path] =
        segments.length === 2 && segments[0].toLowerCase() === 'orgs'
            ? segments.slice(1)
            : segments;

    if (
        !gitHubOwnerPattern.test(owner) ||
        gitHubReservedPaths.has(owner.toLowerCase())
    ) {
        return null;
    }

    if (repository === undefined) {
        return url.hash === ''
            ? { forge: gitHub, owner, repository: null, item: null }
            : null;
    }

    if (!gitHubRepositoryPattern.test(repository)) {
        return null;
    }

    if (path.length === 0) {
        return url.hash === ''
            ? { forge: gitHub, owner, repository, item: null }
            : null;
    }

    const item = gitHubItem(path, url.hash);

    return item ? { forge: gitHub, owner, repository, item } : null;
}

function forgeLinkTo(href: string): ForgeLinkTarget | null {
    const gitHubLink = gitHubLinkTo(href);

    if (gitHubLink) {
        return gitHubLink;
    }

    for (const forge of forges) {
        const match = forge.pattern.exec(href);

        if (match && !forge.reservedPaths.has(match[1].toLowerCase())) {
            const item = match[3] ? forge.items[match[3].toLowerCase()] : null;
            const reference = item ? `${item.mark}${match[4]}` : '';

            return {
                forge,
                owner: match[1],
                repository: match[2],
                item: item
                    ? {
                          suffix: reference,
                          description: `${item.kind} ${reference}`,
                      }
                    : null,
            };
        }
    }

    return null;
}

// Like a dev/null commit link, the whole URL stays in the text, so copying it keeps the link.
function ForgeLink({
    url,
    href,
    target: { forge, owner, repository, item },
    isStatic,
}: {
    url: string;
    href: string;
    target: ForgeLinkTarget;
    isStatic: boolean;
}) {
    const name = repository === null ? owner : `${owner}/${repository}`;
    const label = (
        <>
            <span className="text-[0px]">{url}</span>
            <span
                aria-hidden="true"
                className="font-mono text-[0.92em] wrap-anywhere select-none"
            >
                {/* The mark never wraps onto a line of its own. */}
                <span
                    className={cn('whitespace-nowrap', {
                        'text-muted-foreground': repository !== null,
                    })}
                >
                    <forge.Icon className="mr-[0.2em] inline-block size-[1.15em] align-[-0.25em] text-foreground" />
                    {owner.charAt(0)}
                </span>
                {repository === null ? (
                    owner.slice(1)
                ) : (
                    <>
                        <span className="text-muted-foreground">
                            {owner.slice(1)}/
                        </span>
                        {repository}
                        {item?.suffix}
                    </>
                )}
            </span>
        </>
    );

    if (isStatic) {
        return (
            <span title={href} className="text-primary">
                {label}
            </span>
        );
    }

    return (
        <a
            href={href}
            target="_blank"
            rel="noopener noreferrer nofollow ugc"
            title={href}
            aria-label={`${name}${item ? ` ${item.description}` : ''} on ${forge.name}`}
            className="text-primary hover:underline"
        >
            {label}
        </a>
    );
}

function withPasteis(text: string, pasteisMode: boolean): ReactNode {
    if (!pasteisMode) {
        return <CertificateText text={text} />;
    }

    return pasteisParts(text).map((part, index) =>
        part.pastel ? (
            <img
                key={index}
                src="/pastel-de-nata.svg"
                alt={part.text}
                title={part.text}
                width={20}
                height={20}
                className="inline-block size-[1.25em] object-contain align-[-0.2em]"
            />
        ) : (
            <CertificateText key={index} text={part.text} />
        ),
    );
}

function withWordmarks(
    text: string,
    offset: number,
    pasteisMode: boolean,
): ReactNode[] {
    return text
        .split(
            /(?<![\p{L}\p{M}\p{N}_./-])(\/dev\/null)(?![\p{L}\p{M}\p{N}_/-])/u,
        )
        .map((part, index) =>
            index % 2 === 0 ? (
                <Fragment key={`text-${offset}-${index}`}>
                    {withPasteis(part, pasteisMode)}
                </Fragment>
            ) : (
                <span
                    key={`wordmark-${offset}-${index}`}
                    title={part}
                    className="font-semibold tracking-tight whitespace-nowrap"
                >
                    <AppWordmark />
                </span>
            ),
        );
}

export function Hashtag({
    hashtag,
    guild: postedGuild,
    guildMentions,
}: {
    hashtag: string;
    guild?: GuildBadge | null;
    guildMentions?: GuildMentions;
}) {
    const { auth, guildsEnabled } = usePage().props;
    const handle = hashtag.slice(1).toLowerCase();
    const guild =
        postedGuild ??
        (guildMentions && Object.hasOwn(guildMentions, handle)
            ? guildMentions[handle]
            : undefined);

    if (guild) {
        const canOpenGuild = !!auth.user && guildsEnabled;
        const className =
            'inline-flex max-w-full items-baseline gap-[0.3em] rounded-sm bg-muted px-1 py-0.5 align-baseline font-mono text-[0.875em] leading-none font-normal text-foreground';
        const content = (
            <>
                <GuildIcon
                    guild={{
                        emoji: guild.emoji,
                        icon_url: canOpenGuild ? guild.icon_url : null,
                    }}
                    className="size-[1em] self-center rounded-[2px] bg-transparent"
                />
                <span className="min-w-0 truncate">{guild.name}</span>
            </>
        );

        if (!canOpenGuild) {
            return (
                <span
                    title={`${guild.name} · ${hashtag}`}
                    className={className}
                    data-test="guild-mention"
                >
                    {content}
                </span>
            );
        }

        return (
            <Link
                prefetch
                href={showGuild(guild.handle)}
                title={`${guild.name} · ${hashtag}`}
                aria-label={`${guild.name}, ${hashtag} guild`}
                className={cn(
                    className,
                    'transition-colors hover:bg-primary-soft hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring',
                )}
                data-test="guild-mention"
            >
                {content}
            </Link>
        );
    }

    if (!auth.user) {
        return hashtag;
    }

    return (
        <Link
            prefetch
            href={SearchController.index({ query: { q: hashtag } })}
            className="font-medium text-primary hover:underline"
            data-test="hashtag"
        >
            {hashtag}
        </Link>
    );
}

type RenderProse = (text: string, offset: number) => ReactNode[];

function withHashtags(
    text: string,
    offset: number,
    hashtags: RegExpExecArray[],
    renderProse: RenderProse,
    guildMentions: GuildMentions | undefined,
): ReactNode[] {
    const parts: ReactNode[] = [];
    let position = 0;

    for (const hashtag of hashtags) {
        const index = hashtag.index - offset;

        if (index < position || index + hashtag[0].length > text.length) {
            continue;
        }

        parts.push(
            ...renderProse(text.slice(position, index), offset + position),
            <Hashtag
                key={`hashtag-${hashtag.index}`}
                hashtag={hashtag[0]}
                guildMentions={guildMentions}
            />,
        );

        position = index + hashtag[0].length;
    }

    parts.push(...renderProse(text.slice(position), offset + position));

    return parts;
}

/**
 * The hex colors found in the whole text that fall in this slice of it, as their value with a swatch of the color.
 */
function withColors(
    text: string,
    offset: number,
    colors: Color[],
    hashtags: RegExpExecArray[],
    renderProse: RenderProse,
    guildMentions: GuildMentions | undefined,
): ReactNode[] {
    const parts: ReactNode[] = [];
    let position = 0;

    for (const color of colors) {
        const index = color.index - offset;

        if (index < position || index + color.length > text.length) {
            continue;
        }

        parts.push(
            ...withHashtags(
                text.slice(position, index),
                offset + position,
                hashtags,
                renderProse,
                guildMentions,
            ),
            <span
                key={`color-${color.index}`}
                className="whitespace-nowrap"
                data-test="color"
            >
                <span
                    aria-hidden="true"
                    className="mr-0.5 inline-block size-[0.75em] rounded-sm border border-border align-[-0.05em]"
                    style={{ backgroundColor: `#${color.value}` }}
                />
                {color.label}
            </span>,
        );

        position = index + color.length;
    }

    parts.push(
        ...withHashtags(
            text.slice(position),
            offset + position,
            hashtags,
            renderProse,
            guildMentions,
        ),
    );

    return parts;
}

function withMentions(
    text: string,
    offset: number,
    mentions: Commit['mentions'],
    organizationMentions: Commit['organization_mentions'],
    colors: Color[],
    hashtags: RegExpExecArray[],
    renderProse: RenderProse,
    isStatic: boolean,
    linksEveryMention: boolean,
    guildMentions: GuildMentions | undefined,
): ReactNode[] {
    const parts: ReactNode[] = [];
    let position = 0;

    for (const match of text.matchAll(mentionPattern)) {
        const handle = match[1].toLowerCase();
        const userId =
            mentions && Object.hasOwn(mentions, handle)
                ? mentions[handle]
                : null;
        const organizationId =
            organizationMentions && Object.hasOwn(organizationMentions, handle)
                ? organizationMentions[handle]
                : null;

        parts.push(
            ...withColors(
                text.slice(position, match.index),
                offset + position,
                colors,
                hashtags,
                renderProse,
                guildMentions,
            ),
            isStatic ? (
                match[0]
            ) : userId ? (
                <UserPreview
                    key={`mention-${offset + match.index}`}
                    user={{ handle: match[1] }}
                    userId={userId}
                >
                    <Link
                        prefetch
                        href={show(userId)}
                        className="font-medium text-primary hover:underline"
                        data-test="mention"
                    >
                        {match[0]}
                    </Link>
                </UserPreview>
            ) : organizationId ? (
                <Link
                    prefetch
                    key={`mention-${offset + match.index}`}
                    href={showOrganizationMention(organizationId)}
                    className="font-medium text-primary hover:underline"
                    data-test="organization-mention"
                >
                    {match[0]}
                </Link>
            ) : !linksEveryMention ? (
                match[0]
            ) : (
                // Anyone else may be on GitHub: their page looks them up for members. Guests and crawlers get a
                // missing page, so it isn't followed, nor prefetched, which would ask for it on every hover of a feed...
                <Link
                    key={`mention-${offset + match.index}`}
                    href={showProfile(match[1])}
                    rel="nofollow"
                    className="font-medium text-primary hover:underline"
                    data-test="handle-mention"
                >
                    {match[0]}
                </Link>
            ),
        );

        position = match.index + match[0].length;
    }

    parts.push(
        ...withColors(
            text.slice(position),
            offset + position,
            colors,
            hashtags,
            renderProse,
            guildMentions,
        ),
    );

    return parts;
}

export function LinkifiedText({
    text,
    mentions,
    organizationMentions = null,
    guildMentions,
    pasteisMode = false,
    isStatic = false,
    linksEveryMention = true,
    startsText = false,
}: {
    text: string;
    mentions: Commit['mentions'];
    organizationMentions?: Commit['organization_mentions'];
    guildMentions?: GuildMentions;
    pasteisMode?: boolean;
    isStatic?: boolean;
    linksEveryMention?: boolean;
    // Whether the text is a whole body, so its start is the start of a line.
    startsText?: boolean;
}) {
    const parts: ReactNode[] = [];
    // Colors are found in the prose only, for callers that pass a whole body, code included.
    const prose = withoutCode(text);
    const colors = colorsIn(prose, startsText);
    const hashtags = isStatic ? [] : [...prose.matchAll(hashtagPattern)];
    const renderProse: RenderProse = (text, offset) => {
        const parts: ReactNode[] = [];
        let position = 0;

        const slice = prose.slice(offset, offset + text.length);

        for (const flag of slice.matchAll(flagPattern)) {
            const name = flagNamesByEmoji.get(flag[0]);

            if (name === undefined) {
                continue;
            }

            parts.push(
                ...withWordmarks(
                    text.slice(position, flag.index),
                    offset + position,
                    pasteisMode,
                ),
                // Keep the narrow inline trigger mounted so one pointer entry opens the tooltip.
                <TooltipRoot key={`flag-${offset + flag.index}`}>
                    <TooltipTrigger asChild>
                        <span role="img" aria-label={name}>
                            {flag[0]}
                        </span>
                    </TooltipTrigger>
                    <TooltipContent>{name}</TooltipContent>
                </TooltipRoot>,
            );

            position = flag.index + flag[0].length;
        }

        parts.push(
            ...withWordmarks(
                text.slice(position),
                offset + position,
                pasteisMode,
            ),
        );

        return parts;
    };
    let position = 0;

    for (const match of text.matchAll(urlPattern)) {
        const linkText = withoutTrailingPunctuation(match[0]);
        const href = hrefFor(linkText);

        if (href === null) {
            continue;
        }

        const commitLink = commitLinkPattern.exec(linkText);
        const forgeLink = forgeLinkTo(href);

        parts.push(
            ...withMentions(
                text.slice(position, match.index),
                position,
                mentions,
                organizationMentions,
                colors,
                hashtags,
                renderProse,
                isStatic,
                linksEveryMention,
                guildMentions,
            ),
            commitLink ? (
                <CommitLink
                    key={match.index}
                    url={linkText}
                    handle={commitLink[1]}
                    commit={commitLink[2].toLowerCase()}
                    isStatic={isStatic}
                />
            ) : forgeLink ? (
                <ForgeLink
                    key={match.index}
                    url={linkText}
                    href={href}
                    target={forgeLink}
                    isStatic={isStatic}
                />
            ) : isStatic ? (
                linkText
            ) : (
                <a
                    key={match.index}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer nofollow ugc"
                    title={href}
                    className="wrap-anywhere text-primary hover:underline"
                >
                    <ShortenedUrl url={linkText} />
                </a>
            ),
        );

        position = match.index + linkText.length;
    }

    parts.push(
        ...withMentions(
            text.slice(position),
            position,
            mentions,
            organizationMentions,
            colors,
            hashtags,
            renderProse,
            isStatic,
            linksEveryMention,
            guildMentions,
        ),
    );

    return <>{parts}</>;
}
