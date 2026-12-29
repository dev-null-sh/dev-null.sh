import type { VisitOptions } from '@inertiajs/core';
import { Link, router, usePage } from '@inertiajs/react';
import {
    Ban,
    Ellipsis,
    MessagesSquare,
    Radio,
    RadioOff,
    Volume2,
    VolumeX,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import ConversationController from '@/actions/App/Http/Controllers/ConversationController';
import UserBlockController from '@/actions/App/Http/Controllers/UserBlockController';
import UserLiveNotificationController from '@/actions/App/Http/Controllers/UserLiveNotificationController';
import UserMuteController from '@/actions/App/Http/Controllers/UserMuteController';
import { rememberBlock } from '@/components/follow-button';
import { clearMentionSuggestionsCache } from '@/components/mention-textarea';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { refreshSharedState, useSharedState } from '@/hooks/use-shared-state';
import { cn } from '@/lib/utils';
import type { User } from '@/types';

export function useIsMuting(
    user: Pick<User, 'id'>,
    isMuting: boolean,
): [boolean, (isMuting: boolean) => void] {
    return useSharedState(`is_muting:${user.id}`, isMuting);
}

export function UserSafetyMenu({
    user,
    isMuting: initialIsMuting,
    isBlocking,
    isFollowing = false,
    isNotifyingLive: initialIsNotifyingLive = true,
    canPush = false,
    className,
    onOpenChange,
    onBlockChange,
}: {
    user: Pick<User, 'id' | 'handle'>;
    isMuting: boolean;
    isBlocking: boolean;
    isFollowing?: boolean;
    isNotifyingLive?: boolean;
    canPush?: boolean;
    className?: string;
    onOpenChange?: (isOpen: boolean) => void;
    onBlockChange?: () => void;
}) {
    const { auth } = usePage().props;
    const liveNotificationsEnabled = auth.liveNotificationsEnabled;
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const [isConfirmingBlock, setIsConfirmingBlock] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [isMuting, setIsMuting] = useIsMuting(user, initialIsMuting);
    const notifyLiveKey = `is_notifying_live:${user.id}`;
    const [isNotifyingLive, setIsNotifyingLive] = useSharedState(
        notifyLiveKey,
        isFollowing ? initialIsNotifyingLive : true,
    );

    useEffect(() => {
        // A preview may mount the menu without follow data; only a menu that
        // knows the follow state is allowed to publish it.
        if (!isFollowing) {
            return;
        }

        refreshSharedState(new Map([[notifyLiveKey, initialIsNotifyingLive]]));
    }, [initialIsNotifyingLive, isFollowing, notifyLiveKey]);

    const changeOpen = (menu: boolean, dialog: boolean) => {
        setIsMenuOpen(menu);
        setIsConfirmingBlock(dialog);
        onOpenChange?.(menu || dialog);
    };

    const visit = (
        action: Parameters<typeof router.visit>[0],
        options: Pick<
            VisitOptions,
            | 'onStart'
            | 'onSuccess'
            | 'onCancel'
            | 'onNetworkError'
            | 'onHttpException'
        >,
    ) => {
        visitSafety(action, {
            ...options,
            onStart: (visit) => {
                setIsSaving(true);
                options.onStart?.(visit);
            },
            onFinish: () => {
                setIsSaving(false);
                changeOpen(false, false);
            },
        });
    };

    const toggleMute = () => {
        const rollBack = () => setIsMuting(isMuting);

        visit(
            isMuting
                ? UserMuteController.destroy(user)
                : UserMuteController.store(user),
            {
                onStart: () => setIsMuting(!isMuting),
                onCancel: rollBack,
                onNetworkError: rollBack,
                onHttpException: rollBack,
            },
        );
    };

    const toggleLiveNotification = () => {
        const next = !isNotifyingLive;
        const rollBack = () => {
            setIsNotifyingLive(isNotifyingLive);
            setIsSaving(false);
        };

        router.visit(
            next
                ? UserLiveNotificationController.store(user)
                : UserLiveNotificationController.destroy(user),
            {
                preserveScroll: true,
                preserveState: true,
                only: ['isNotifyingLive'],
                onStart: () => {
                    setIsSaving(true);
                    setIsNotifyingLive(next);
                },
                onSuccess: () => {
                    setIsSaving(false);
                    changeOpen(false, false);
                },
                onError: rollBack,
                onCancel: rollBack,
                onNetworkError: rollBack,
                onHttpException: rollBack,
            },
        );
    };

    return (
        <>
            <DropdownMenu
                modal={false}
                open={isMenuOpen}
                onOpenChange={(open) => changeOpen(open, isConfirmingBlock)}
            >
                <DropdownMenuTrigger asChild>
                    <Button
                        variant="outline"
                        size="icon"
                        className={cn('shrink-0', className)}
                        aria-label={`More options for @${user.handle}`}
                        data-test="user-safety-menu"
                    >
                        <Ellipsis />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                    {canPush && (
                        <>
                            <DropdownMenuItem asChild>
                                <Link
                                    href={ConversationController.show(user)}
                                    data-test="user-remote"
                                >
                                    <MessagesSquare />
                                    Remote @{user.handle}
                                </Link>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                        </>
                    )}
                    {isFollowing && !isMuting && liveNotificationsEnabled && (
                        <DropdownMenuItem
                            disabled={isSaving}
                            onSelect={toggleLiveNotification}
                            data-test="live-notification-toggle"
                        >
                            {isNotifyingLive ? <RadioOff /> : <Radio />}
                            {isNotifyingLive
                                ? 'Turn off Live notify'
                                : 'Notify when Live'}
                        </DropdownMenuItem>
                    )}
                    <DropdownMenuItem disabled={isSaving} onSelect={toggleMute}>
                        {isMuting ? <Volume2 /> : <VolumeX />}
                        {isMuting
                            ? `Unmute @${user.handle}`
                            : `Mute @${user.handle}`}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        variant={isBlocking ? 'default' : 'destructive'}
                        disabled={isSaving}
                        onSelect={() =>
                            isBlocking
                                ? visit(UserBlockController.destroy(user), {
                                      onSuccess: () => onBlockChange?.(),
                                  })
                                : changeOpen(false, true)
                        }
                    >
                        <Ban />
                        {isBlocking
                            ? `Unblock @${user.handle}`
                            : `Block @${user.handle}`}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>

            <BlockUserDialog
                user={user}
                open={isConfirmingBlock}
                onOpenChange={(open) => changeOpen(false, open)}
                onBlockChange={onBlockChange}
            />
        </>
    );
}

/**
 * Muting and blocking change whose commits and mentions you see, so every cached page and suggestion forgets them.
 */
export function visitSafety(
    action: Parameters<typeof router.visit>[0],
    { onSuccess, ...options }: VisitOptions = {},
): void {
    router.visit(action, {
        preserveScroll: true,
        preserveState: true,
        ...options,
        onSuccess: (page) => {
            clearMentionSuggestionsCache();

            onSuccess?.(page);

            router.flushAll();
            router.reload({ only: ['hotTopics'] });
        },
    });
}

export function BlockUserDialog({
    user,
    open,
    onOpenChange,
    onBlockChange,
}: {
    user: Pick<User, 'id' | 'handle'>;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onBlockChange?: () => void;
}) {
    const [isSaving, setIsSaving] = useState(false);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogTitle>Block @{user.handle}?</DialogTitle>
                <DialogDescription>
                    You'll stop following each other. Neither of you will be
                    able to message, follow, reply to, or star the other, or see
                    each other's commits. They won't be told, but they'll see
                    your profile as unavailable. You can unblock them any time
                    from your settings.
                </DialogDescription>

                <DialogFooter className="gap-2">
                    <DialogClose asChild>
                        <Button variant="outline">Cancel</Button>
                    </DialogClose>

                    <Button
                        variant="destructive"
                        disabled={isSaving}
                        onClick={() =>
                            visitSafety(UserBlockController.store(user), {
                                onStart: () => setIsSaving(true),
                                onFinish: () => {
                                    setIsSaving(false);
                                    onOpenChange(false);
                                },
                                onSuccess: () => {
                                    rememberBlock(user);
                                    onBlockChange?.();
                                },
                            })
                        }
                        data-test="confirm-block-button"
                    >
                        Block
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
