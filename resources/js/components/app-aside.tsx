import { Link, usePage } from '@inertiajs/react';
import { Search } from 'lucide-react';
import AboutController from '@/actions/App/Http/Controllers/AboutController';
import ApiDocsController from '@/actions/App/Http/Controllers/ApiDocsController';
import AppController from '@/actions/App/Http/Controllers/AppController';
import ChangelogController from '@/actions/App/Http/Controllers/ChangelogController';
import PartnerController from '@/actions/App/Http/Controllers/PartnerController';
import PrivacyController from '@/actions/App/Http/Controllers/PrivacyController';
import TermsController from '@/actions/App/Http/Controllers/TermsController';
import { GitHubIcon } from '@/components/github-icon';
import { HotTopics } from '@/components/hot-topics';
import { LiveFollowing } from '@/components/live-following';
import NewYearSnippet from '@/components/new-year-snippet';
import { Button } from '@/components/ui/button';
import { WhoToFollow } from '@/components/who-to-follow';
import { WordmarkText } from '@/components/wordmark-text';
import { useKeyLabels } from '@/lib/keyboard';
import { formatExactCount } from '@/lib/numbers';
import { login } from '@/routes';

export function AppAside({
    onShowShortcuts,
    onSearch,
}: {
    onShowShortcuts: () => void;
    onSearch: () => void;
}) {
    const { user } = usePage().props.auth;
    const { developersCount } = usePage().props;
    const keys = useKeyLabels();

    return (
        <aside className="sticky top-0 hidden h-svh w-80 shrink-0 scrollbar-none flex-col gap-8 overflow-y-auto p-6 xl:flex">
            <button
                type="button"
                onClick={onSearch}
                className="-mb-2 flex h-11 items-center gap-2.5 rounded-lg border bg-card px-4 py-2.5 text-[15px] text-muted-foreground transition-colors hover:border-input hover:text-foreground"
                data-test="search-button"
            >
                <Search className="size-4" />
                Search
                <kbd className="ml-auto rounded-sm border border-b-2 bg-muted px-1.5 font-mono text-xs">
                    {keys.combo(keys.mod, 'K')}
                </kbd>
            </button>

            <NewYearSnippet />

            {user === null && (
                <section
                    aria-labelledby="aside-sign-in"
                    className="rounded-lg border bg-card p-4"
                >
                    <h2 id="aside-sign-in" className="font-semibold">
                        <WordmarkText>New to /dev/null?</WordmarkText>
                    </h2>
                    <p className="mt-1 text-sm text-pretty text-muted-foreground">
                        {developersCount
                            ? `${formatExactCount(developersCount)}+ developers are already here. Sign in with GitHub to follow them, star commits, and join the conversation.`
                            : 'Sign in with GitHub to follow developers, star commits, and join the conversation.'}
                    </p>
                    <Button className="mt-4 w-full" asChild>
                        <a href={login().url} data-test="aside-login-button">
                            <GitHubIcon className="size-4" />
                            Sign in with GitHub
                        </a>
                    </Button>
                    <p className="mt-3 text-xs text-pretty text-muted-foreground">
                        By signing in, you confirm you're at least 16 and agree
                        to the{' '}
                        <Link
                            href={TermsController.show()}
                            prefetch
                            className="underline underline-offset-4 hover:text-foreground"
                        >
                            terms
                        </Link>{' '}
                        and the{' '}
                        <Link
                            href={PrivacyController.show()}
                            prefetch
                            className="underline underline-offset-4 hover:text-foreground"
                        >
                            privacy policy
                        </Link>
                        .
                    </p>
                </section>
            )}

            <LiveFollowing />
            <HotTopics />
            <WhoToFollow />

            <div className="-mt-4 flex flex-col gap-2 border-t pt-4 text-sm text-muted-foreground">
                <div className="flex flex-wrap gap-x-2.5 gap-y-1">
                    <Link
                        href={AboutController.show()}
                        prefetch
                        className="transition-colors hover:text-foreground"
                    >
                        About
                    </Link>
                    <Link
                        href={PartnerController.index()}
                        prefetch
                        className="transition-colors hover:text-foreground"
                    >
                        Partners
                    </Link>
                    <Link
                        href={AppController.index()}
                        prefetch
                        className="transition-colors hover:text-foreground"
                    >
                        Apps
                    </Link>
                    <Link
                        href={ApiDocsController.show('introduction')}
                        prefetch
                        className="transition-colors hover:text-foreground"
                    >
                        API
                    </Link>
                    <Link
                        href={ChangelogController.index()}
                        prefetch
                        className="transition-colors hover:text-foreground"
                    >
                        Changelog
                    </Link>
                </div>
                <div className="flex gap-2.5">
                    <nav aria-label="Legal" className="flex gap-2.5">
                        <Link
                            href={TermsController.show()}
                            prefetch
                            className="transition-colors hover:text-foreground"
                        >
                            Terms
                        </Link>
                        <Link
                            href={PrivacyController.show()}
                            prefetch
                            className="transition-colors hover:text-foreground"
                        >
                            Privacy
                        </Link>
                    </nav>
                    <a
                        href="https://status.everfold.app/@dev-null"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="transition-colors hover:text-foreground"
                    >
                        Status
                    </a>
                </div>
            </div>

            <button
                type="button"
                onClick={onShowShortcuts}
                className="mt-auto flex items-center gap-2 self-start rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
                Keyboard shortcuts
                <kbd className="min-w-5 rounded-sm border border-b-2 bg-muted px-1 text-center font-mono text-xs">
                    ?
                </kbd>
            </button>
        </aside>
    );
}
