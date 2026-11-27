import { useHttp, usePage } from '@inertiajs/react';
import { Languages } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import CommitTranslationController from '@/actions/App/Http/Controllers/CommitTranslationController';
import { useCommitNotFound } from '@/hooks/use-deleted-resources';
import { signIn } from '@/lib/auth';
import { changesSince, readAt } from '@/lib/commit-changes';
import { coalesce, commitChannel, listen } from '@/lib/realtime';
import type { BodySegment, Commit, CommitTranslation } from '@/types';

/**
 * The segments actually drawn in the place a collapsed body occupies, so callers can hide only the images already
 * visible there. Feed segments win, then the folded excerpt, then the whole body.
 */
export function shownCommitSegments(
    commit: Commit,
    translated: CommitTranslation['translated'],
): BodySegment[] {
    if (translated) {
        return (
            translated.feed_segments ??
            translated.preview_segments ??
            translated.body_segments
        );
    }

    return (
        commit.feed_segments ?? commit.preview_segments ?? commit.body_segments
    );
}

export function useCommitTranslation(commit: Commit) {
    const { auth, now: serverNow } = usePage().props;
    const commitNotFound = useCommitNotFound();
    const bodyRef = useRef<HTMLDivElement>(null);
    const [bodyHeight, setBodyHeight] = useState<number>();
    const [generated, setGenerated] = useState<{
        body: string;
        source: Commit['translation'];
        translation: CommitTranslation | null;
    } | null>(null);
    const [display, setDisplay] = useState<'original' | 'translated' | null>(
        null,
    );
    // The reader's language, saved or from the browser, which a change saved elsewhere replaces on every page.
    const language =
        auth.translationLanguage ?? commit.translation?.language ?? null;
    const translation =
        generated?.body === commit.body &&
        generated.translation?.language === language
            ? generated.translation
            : commit.translation;
    const request = useHttp<
        { language: string },
        { translation: CommitTranslation | null }
    >({ language: language ?? 'en' });
    const translated =
        (display === 'translated' ||
            (display === null && auth.automaticTranslation)) &&
        translation?.translated;
    const isApproved = commit.status === 'approved';
    const readSince = useRef(Math.min(serverNow - 5_000, readAt()));
    const isTranslated = Boolean(translation?.translated);
    const isOtherLanguage =
        translation !== null &&
        translation !== undefined &&
        translation.language !== language;

    // A translation finished for someone else is read again in this reader's language; showing the original stays.
    useEffect(() => {
        if (!isApproved || language === null) {
            return;
        }

        const controller = new AbortController();
        const body = commit.body;
        let needsRead = isOtherLanguage;
        const read = coalesce(async () => {
            const since = readAt();
            const response = await fetch(
                CommitTranslationController.show.url(commit.id, {
                    query: { language },
                }),
                {
                    headers: { Accept: 'application/json' },
                    cache: 'no-store',
                    signal: controller.signal,
                },
            );

            if (response.ok) {
                const fresh = (await response.json()) as {
                    translation: CommitTranslation | null;
                };

                readSince.current = since;
                needsRead = false;
                setGenerated({
                    body,
                    source: commit.translation,
                    translation: fresh.translation,
                });
            }
        }, 500);
        const refresh = () => {
            needsRead = true;
            read.request();
        };
        // A translation finished while not listening is learnt by asking, with every commit shown, what was
        // translated since: joining does while none is shown yet, and reads again only those.
        const catchUp = async () => {
            if (needsRead) {
                read.request();

                return;
            }

            if (isTranslated) {
                return;
            }

            const since = readSince.current;
            const checkedAt = readAt();
            const change = await changesSince(commit.id, since);

            if (change === null || change.translated) {
                refresh();
            } else {
                readSince.current = checkedAt;
            }
        };
        const stop = listen(
            commitChannel(commit.id),
            { translation: refresh },
            () => void catchUp(),
        );

        // Shown in another language than the reader's: read again in theirs, keeping Show original if chosen.
        if (isOtherLanguage) {
            refresh();
        }

        return () => {
            stop();
            read.cancel();
            controller.abort();
        };
    }, [
        commit.id,
        commit.body,
        commit.translation,
        isApproved,
        language,
        isTranslated,
        isOtherLanguage,
    ]);

    const translate = async () => {
        setBodyHeight(bodyRef.current?.getBoundingClientRect().height);

        if (translation?.translated) {
            setDisplay('translated');
            return;
        }

        if (!auth.user) {
            signIn();
            return;
        }

        request.transform(() => ({ language: language ?? 'en' }));

        let isNotFound = false;
        let failureMessage = 'Could not translate this commit. Try again.';

        try {
            const response = await request.submit(
                CommitTranslationController.store(commit.id),
                {
                    onHttpException: (response) => {
                        isNotFound = commitNotFound(commit.id, response);

                        if (
                            response.status === 503 &&
                            response.headers['content-type']?.includes(
                                'application/json',
                            )
                        ) {
                            const { message } = JSON.parse(response.data) as {
                                message: string;
                            };
                            failureMessage = message;
                        }
                    },
                },
            );
            setGenerated({
                body: commit.body,
                source: commit.translation,
                translation: response.translation,
            });
            setDisplay('translated');
        } catch {
            if (!isNotFound) {
                toast.error(failureMessage);
            }
        }
    };

    return {
        bodyRef,
        bodyStyle: { minHeight: bodyHeight },
        segments: translated ? translated.body_segments : commit.body_segments,
        previewSegments:
            (translated
                ? translated.preview_segments
                : commit.preview_segments) ?? null,
        feedSegments:
            (translated ? translated.feed_segments : commit.feed_segments) ??
            null,
        // What FoldedCommitBody renders, so callers can hide only the images that are already visible inline.
        shownSegments: shownCommitSegments(commit, translated || null),
        guildMentions: translated
            ? generated?.translation === translation &&
              generated.source !== commit.translation &&
              commit.translation?.language === language &&
              commit.translation.translated
                ? commit.translation.translated.guild_mentions
                : translated.guild_mentions
            : commit.guild_mentions,
        notice: translation?.available ? (
            <div className="flex min-h-5 min-w-0 items-center gap-1 text-xs text-muted-foreground">
                {translated && (
                    <>
                        <span
                            className="truncate"
                            title={`Translated from ${translation.source_name}`}
                        >
                            Translated from {translation.source_name}
                        </span>
                        <span aria-hidden>·</span>
                        <button
                            type="button"
                            onClick={() => {
                                setBodyHeight(
                                    bodyRef.current?.getBoundingClientRect()
                                        .height,
                                );
                                setDisplay('original');
                            }}
                            className="shrink-0 text-primary hover:underline"
                        >
                            Show original
                        </button>
                    </>
                )}
            </div>
        ) : null,
        button: translation?.available ? (
            <button
                type="button"
                onClick={() => void translate()}
                disabled={request.processing || Boolean(translated)}
                aria-label={
                    request.processing
                        ? 'Translating commit'
                        : 'Translate commit'
                }
                aria-busy={request.processing}
                className="flex items-center gap-1.5 rounded-md px-2 py-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50 sm:min-w-24"
                data-test="translate-commit"
            >
                <Languages className="size-4" aria-hidden />
                <span className="sr-only sm:not-sr-only">Translate</span>
            </button>
        ) : null,
    };
}
