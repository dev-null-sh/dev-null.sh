import { Head, usePage, usePoll } from '@inertiajs/react';
import { useCallback, useEffect, useState } from 'react';
import { AppAside } from '@/components/app-aside';
import {
    AppNav,
    MobileCommitButton,
    MobileHeader,
    MobileNav,
} from '@/components/app-nav';
import { CallBar, CallLeaveWarning } from '@/components/chat/call';
import { ChatDock } from '@/components/chat/chat-dock';
import {
    CommitComposerDialog,
    focusVisibleComposer,
} from '@/components/commit-composer-dialog';
import { CommitImageViewer } from '@/components/commit-image-viewer';
import { CommitStarPolling } from '@/components/commit-star-polling';
import { DeletedPageDialog } from '@/components/deleted-page-dialog';
import { ExternalLinkGuard } from '@/components/external-link-guard';
import { endStream, GoLiveDialog } from '@/components/go-live-dialog';
import { GuestJoinSheet } from '@/components/guest-join-sheet';
import { KeyboardShortcutsDialog } from '@/components/keyboard-shortcuts-dialog';
import { LocalSignInDialog } from '@/components/local-sign-in-dialog';
import { MobileAppSuggestion } from '@/components/mobile-app-suggestion';
import { ProductHuntBanner } from '@/components/product-hunt-banner';
import { SearchDialog } from '@/components/search-dialog';
import { TermsDialog } from '@/components/terms-dialog';
import {
    useChat,
    useRemoteAlerts,
    useRemoteUpdates,
    useUnreadMessages,
} from '@/hooks/use-chat';
import { useIsComposerInView } from '@/hooks/use-composer-visibility';
import { usePageDeletion } from '@/hooks/use-deleted-resources';
import { useFaviconDot } from '@/hooks/use-favicon-dot';
import { useFixedPage } from '@/hooks/use-fixed-page';
import { useKeyboardShortcuts } from '@/hooks/use-keyboard-shortcuts';
import { useLiveStream } from '@/hooks/use-live-stream';
import { useNavOpen } from '@/hooks/use-nav-open';
import { useIsListening } from '@/hooks/use-realtime';
import { useTabSlide } from '@/hooks/use-tab-slide';
import { signIn } from '@/lib/auth';
import { backgroundPollOptions } from '@/lib/background-poll';
import { isPageGone } from '@/lib/deleted-resources';
import type { IssueKind } from '@/lib/issue-commands';
import { userChannel } from '@/lib/realtime';
import type { SearchAction } from '@/lib/search-actions';
import { cn } from '@/lib/utils';
import type { AppLayoutProps } from '@/types';

export default function AppLayout({ children }: AppLayoutProps) {
    const {
        component,
        props: { auth, isLiteMobileApp },
    } = usePage();
    const { isLayoutOpen } = useNavOpen();
    const [isShowingShortcuts, setIsShowingShortcuts] = useState(false);
    const [isSearching, setIsSearching] = useState(false);
    const [isComposing, setIsComposing] = useState(false);
    const [composingIssue, setComposingIssue] = useState<IssueKind | null>(
        null,
    );
    const [isGoingLive, setIsGoingLive] = useState(false);
    const showShortcuts = useCallback(() => setIsShowingShortcuts(true), []);
    const openSearch = useCallback(() => setIsSearching(true), []);
    const isGuest = auth.user === null;
    const isMessages = component.startsWith('conversation/');
    const hasComposer = component === 'log/show' && !isGuest;
    const isComposerInView = useIsComposerInView();
    const { deletedPage, markPageDeleted } = usePageDeletion();
    const compose = useCallback(() => {
        if (isGuest) {
            signIn();

            return;
        }

        if (!focusVisibleComposer()) {
            setComposingIssue(null);
            setIsComposing(true);
        }
    }, [isGuest]);

    const runSearchAction = (action: SearchAction) => {
        if (action === 'go-live') {
            setIsGoingLive(true);

            return;
        }

        if (action === 'end-stream') {
            endStream();

            return;
        }

        setComposingIssue(action === 'commit' ? null : action);
        setIsComposing(true);
    };

    useKeyboardShortcuts(
        auth.user,
        auth.log,
        auth.remotes !== null,
        showShortcuts,
        openSearch,
        compose,
    );
    useTabSlide();
    const unreadMessages = useUnreadMessages();
    useFixedPage(isMessages);
    useRemoteAlerts(auth.remotes !== null ? (auth.user?.id ?? null) : null);
    useRemoteUpdates(auth.remotes !== null ? (auth.user?.id ?? null) : null);
    useFaviconDot(auth.unreadNotificationsCount + unreadMessages > 0);
    const isOwnStreamLive = useLiveStream(auth.user) !== null;
    const isHearingCounts = useIsListening(
        auth.user === null ? null : userChannel(auth.user.id),
    );

    return (
        <>
            <a
                href="#main"
                className="sr-only rounded-md bg-primary text-sm font-medium text-primary-foreground outline-none focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2 focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
                Skip to main content
            </a>
            {!isMessages && <ProductHuntBanner />}
            <ExternalLinkGuard />
            <div
                data-nav={isLayoutOpen ? 'expanded' : 'collapsed'}
                className="mx-auto flex min-h-svh w-full max-w-[1264px] justify-center"
            >
                {deletedPage === null && (
                    <NotificationCountPolling
                        key={isHearingCounts ? 'heard' : 'polled'}
                        interval={isHearingCounts ? 300_000 : 30_000}
                        component={component}
                        isInbox={component === 'notification/index'}
                        onNotFound={markPageDeleted}
                    />
                )}
                <div
                    data-nav-rail
                    className="sticky top-[var(--launch-banner-height,0px)] hidden h-[calc(100svh-var(--launch-banner-height,0px))] w-20 shrink-0 md:block lg:w-(--sidebar-width)"
                >
                    <AppNav onSearch={openSearch} onCompose={compose} />
                </div>

                <div className="flex min-w-0 flex-1 flex-col bg-card md:contents">
                    {/* Remotes have their own bar, so phones keep the height for the chat.
                        Outside #main so the skip link lands after these repeated controls. */}
                    {!isMessages && <MobileHeader onSearch={openSearch} />}
                    <main
                        id="main"
                        tabIndex={-1}
                        data-main
                        className={cn(
                            'min-w-0 flex-1 bg-card pb-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:max-w-[620px] md:border-x md:pb-0 lg:max-w-[calc(876px-var(--sidebar-width))]',
                            {
                                'pb-20 md:max-w-[940px] lg:max-w-[calc(1196px-var(--sidebar-width))]':
                                    isMessages,
                            },
                        )}
                    >
                        <div data-nav-content>
                            <CommitStarPolling>{children}</CommitStarPolling>
                        </div>
                    </main>
                </div>

                {!isMessages && (
                    <AppAside
                        onShowShortcuts={showShortcuts}
                        onSearch={openSearch}
                    />
                )}

                <MobileNav>
                    {!isMessages && (
                        <MobileCommitButton
                            isHidden={hasComposer && isComposerInView}
                            onCompose={compose}
                        />
                    )}
                    {!isMessages &&
                        component !== 'app/index' &&
                        !isLiteMobileApp && <MobileAppSuggestion />}
                </MobileNav>

                {deletedPage === null ? (
                    <CommitImageViewer />
                ) : (
                    <DeletedPageDialog page={deletedPage} />
                )}

                {auth.user !== null && auth.remotes !== null && !isMessages && (
                    <ChatDock user={auth.user} />
                )}
                {auth.user !== null && auth.remotes !== null && (
                    <>
                        <CallBar user={auth.user} />
                        <CallLeaveWarning />
                    </>
                )}

                <SearchDialog
                    open={isSearching}
                    onOpenChange={setIsSearching}
                    onAction={isGuest ? undefined : runSearchAction}
                    isLive={isOwnStreamLive}
                />

                <CommitComposerDialog
                    open={isComposing}
                    onOpenChange={setIsComposing}
                    issue={composingIssue}
                />

                {!isGuest && (
                    <GoLiveDialog
                        open={isGoingLive}
                        onOpenChange={setIsGoingLive}
                    />
                )}

                <KeyboardShortcutsDialog
                    open={isShowingShortcuts}
                    onOpenChange={setIsShowingShortcuts}
                    canModerate={auth.isAdmin}
                    hasRemotes={auth.remotes !== null}
                />

                {isGuest && <LocalSignInDialog />}

                {isGuest && <GuestJoinSheet />}

                {auth.user !== null && <TermsDialog user={auth.user} />}
            </div>
            <NotificationTitle />
        </>
    );
}

function NotificationTitle() {
    const {
        url,
        props: { auth },
    } = usePage();
    const { notificationTitle } = useChat();
    const unread = useUnreadMessages() + auth.unreadNotificationsCount;

    // A fresh provider takes precedence over the page's title; removing it restores that title after the alert.
    return (
        <Head
            key={JSON.stringify([url, unread, notificationTitle])}
            title={notificationTitle ?? undefined}
        />
    );
}

/**
 * The counts reload with the page's own URL, so they are also what first finds out that the page's commit is gone: the
 * page then stays as it was, instead of turning into a 404, and the polling stops until another page is visited. While
 * the counts are refreshed live, this only backs them up.
 */
function NotificationCountPolling({
    interval,
    component,
    isInbox,
    onNotFound,
}: {
    interval: number;
    component: string;
    isInbox: boolean;
    onNotFound: () => void;
}) {
    const { start, stop } = usePoll(
        interval,
        backgroundPollOptions({
            only: ['auth.unreadNotificationsCount', 'auth.unreadMessagesCount'],
            onHttpException: (response) => {
                if (response.status !== 404) {
                    return;
                }

                if (isPageGone(response, component)) {
                    onNotFound();
                }

                return false;
            },
        }),
        { mode: 'rest', background: 'throttle' },
    );

    useEffect(() => {
        if (!isInbox) {
            return;
        }

        const toggle = () => (document.hidden ? start() : stop());

        toggle();
        document.addEventListener('visibilitychange', toggle);

        return () => {
            document.removeEventListener('visibilitychange', toggle);
            start();
        };
    }, [isInbox, start, stop]);

    return null;
}
