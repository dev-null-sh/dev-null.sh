import { router } from '@inertiajs/react';
import { useEffect } from 'react';
import ConversationController from '@/actions/App/Http/Controllers/ConversationController';
import LogController from '@/actions/App/Http/Controllers/LogController';
import NotificationController from '@/actions/App/Http/Controllers/NotificationController';
import StarredCommitController from '@/actions/App/Http/Controllers/StarredCommitController';
import { signIn } from '@/lib/auth';
import { commitActionScope } from '@/lib/commit-shortcuts';
import { hasModKey } from '@/lib/keyboard';
import { show } from '@/routes/user';
import { edit } from '@/routes/user-profile';
import type { Log, User } from '@/types';

export function isTyping(target: EventTarget | null): boolean {
    return (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
            ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
    );
}

function moveCommitFocus(step: 1 | -1): void {
    const commits = [
        ...document.querySelectorAll<HTMLElement>('[data-commit]'),
    ];

    if (commits.length === 0) {
        return;
    }

    const current = commits.findIndex((commit) =>
        commit.contains(document.activeElement),
    );
    const next =
        current === -1
            ? step === 1
                ? 0
                : commits.length - 1
            : Math.min(Math.max(current + step, 0), commits.length - 1);

    focusCommit(commits[next]);
}

export function focusCommit(commit: HTMLElement): void {
    commit.focus({ preventScroll: true });
    commit.scrollIntoView({ block: 'nearest' });
}

/**
 * Focus inside a reply acts on that reply, not on the commit card around it.
 *
 * A deleted commit's actions are inert, which stops pointers and focus but not a scripted click.
 */
function focusedCommitAction(key: string): HTMLButtonElement | null {
    const action = commitActionScope(
        document.activeElement,
        document,
    )?.querySelector<HTMLButtonElement>(
        `button[aria-keyshortcuts="${CSS.escape(key)}"]`,
    );

    return action && !action.closest('[inert]') ? action : null;
}

/**
 * The collapse button only shows where the nav can widen, so the shortcut does nothing where it is hidden.
 */
function toggleNav(): boolean {
    const toggle = document.querySelector<HTMLButtonElement>(
        'button[aria-keyshortcuts~="Meta+B"]',
    );

    if (!toggle?.checkVisibility()) {
        return false;
    }

    toggle.click();

    return true;
}

function openFocusedCommit(): boolean {
    const commit = document.activeElement;

    if (
        !(commit instanceof HTMLElement) ||
        !commit.matches('[data-commit]') ||
        !commit.dataset.permalink
    ) {
        return false;
    }

    router.visit(commit.dataset.permalink);

    return true;
}

/**
 * Guests have no log, profile, or settings to go to, so those shortcuts take them to sign in.
 */
export function useKeyboardShortcuts(
    user: User | null,
    log: Log | null,
    hasRemotes: boolean,
    onShowHelp: () => void,
    onSearch: () => void,
    onCompose: () => void,
): void {
    useEffect(() => {
        let awaitingGoTo = false;
        let goToTimeout: ReturnType<typeof setTimeout> | undefined;

        const goTo: Record<string, () => void> =
            user === null || log === null
                ? {
                      l: signIn,
                      f: signIn,
                      a: signIn,
                      e: signIn,
                      p: signIn,
                      s: signIn,
                      n: signIn,
                      '*': signIn,
                  }
                : {
                      l: () => router.visit(LogController.show(log)),
                      f: () => router.visit(LogController.show('following')),
                      a: () => router.visit(LogController.show('latest')),
                      e: () => router.visit(LogController.show('trending')),
                      p: () => router.visit(show(user)),
                      s: () => router.visit(edit()),
                      n: () => router.visit(NotificationController.index()),
                      '*': () => router.visit(StarredCommitController.index()),
                      ...(hasRemotes && {
                          m: () => router.visit(ConversationController.index()),
                      }),
                  };

        const onKeyDown = (event: KeyboardEvent) => {
            if (hasModKey(event) && event.key.toLowerCase() === 'k') {
                event.preventDefault();
                onSearch();

                return;
            }

            if (
                event.defaultPrevented ||
                isTyping(event.target) ||
                document.querySelector(
                    '[role="dialog"][data-state="open"], [role="dialog"][aria-modal="true"]',
                )
            ) {
                return;
            }

            if (
                hasModKey(event) &&
                (event.key.toLowerCase() === 'b' ||
                    (event.code === 'KeyB' && !/^[a-z]$/i.test(event.key))) &&
                !event.shiftKey &&
                !event.altKey &&
                !event.repeat
            ) {
                if (toggleNav()) {
                    event.preventDefault();
                }

                return;
            }

            if (event.metaKey || event.ctrlKey || event.altKey) {
                return;
            }

            if (awaitingGoTo) {
                awaitingGoTo = false;
                clearTimeout(goToTimeout);

                if (goTo[event.key]) {
                    event.preventDefault();
                    goTo[event.key]();
                }

                return;
            }

            if (event.key === 'Enter') {
                if (openFocusedCommit()) {
                    event.preventDefault();
                }

                return;
            }

            const commitAction = focusedCommitAction(event.key);

            if (commitAction) {
                event.preventDefault();
                commitAction.click();

                return;
            }

            const actions: Record<string, () => void> = {
                j: () => moveCommitFocus(1),
                k: () => moveCommitFocus(-1),
                c: onCompose,
                '/': onSearch,
                '?': onShowHelp,
                g: () => {
                    awaitingGoTo = true;
                    goToTimeout = setTimeout(() => {
                        awaitingGoTo = false;
                    }, 1000);
                },
            };

            if (actions[event.key]) {
                event.preventDefault();
                actions[event.key]();
            }
        };

        window.addEventListener('keydown', onKeyDown);

        return () => {
            window.removeEventListener('keydown', onKeyDown);
            clearTimeout(goToTimeout);
        };
    }, [user, log, hasRemotes, onShowHelp, onSearch, onCompose]);
}
