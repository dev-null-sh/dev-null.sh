<?php

declare(strict_types=1);

use App\Actions\UpdateCommitHotScores;
use App\Enums\Feature;
use App\Enums\LivePlatform;
use App\Enums\Log;
use App\Jobs\DetectCommitLanguage;
use App\Models\Commit;
use App\Models\CommitImage;
use App\Models\Guild;
use App\Models\LinkPreview;
use App\Models\User;
use App\Services\CommitBodies;
use App\Services\Features;
use Illuminate\Database\Eloquent\Factories\Sequence;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;

beforeEach(function (): void {
    $this->user = User::factory()->create();
    $this->keyPair = apiKeyPairFor($this->user);
});

it('lists the latest commits of everyone, newest first', function (): void {
    $author = User::factory()->create([
        'handle' => 'octocat',
        'name' => 'The Octocat',
        'avatar_url' => 'https://avatars.githubusercontent.com/u/583231',
    ]);
    $older = Commit::factory()->for($author)->create(['body' => 'It was DNS.', 'created_at' => now()->subMinute(), 'pasteis_count' => 2]);
    $newer = Commit::factory()->for($this->user)->pending()->create(['body' => 'Mine, pending']);
    Commit::factory()->for($older, 'parent')->create(['created_at' => now()->subSeconds(30)]);
    $reply = Commit::factory()->for($older, 'parent')->create(['created_at' => now()->subSeconds(20)]);
    Commit::factory()->for($older, 'parent')->pending()->create();
    Commit::factory()->pending()->create();

    $response = signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'latest'));

    $response->assertOk()
        ->assertJsonCount(2, 'data')
        ->assertJsonPath('data.0.id', $newer->id)
        ->assertJsonPath('data.0.status', 'pending')
        ->assertJsonPath('data.0.replies_count', 0)
        ->assertJsonPath('data.0.reply_preview', ['data' => [], 'next_cursor' => null])
        ->assertJsonPath('data.1.reply_preview.data.*.id', [$reply->id])
        ->assertJsonPath('data.1.reply_preview.data.0.author.id', $reply->user_id)
        ->assertJsonPath('data.1.reply_preview.data.0.parent_id', $older->id);

    expect($response->json('data.1.reply_preview.next_cursor'))->toBeString();

    expect(collect($response->json('data.1'))->except('reply_preview')->all())->toBe([
        'id' => $older->id,
        'short_hash' => mb_substr(str_replace('-', '', $older->id), -7),
        'body' => 'It was DNS.',
        'guild_handle' => null,
        'guild' => null,
        'parent_id' => null,
        'html_url' => route('commit.show', [$author, $older]),
        'created_at' => now()->subMinute()->toIso8601ZuluString(),
        'stars_count' => 0,
        'replies_count' => 2,
        'link_preview' => null,
        'images' => [],
        'author' => [
            'type' => 'user',
            'id' => $author->id,
            'handle' => 'octocat',
            'name' => 'The Octocat',
            'avatar_url' => 'https://avatars.githubusercontent.com/u/583231',
            'bio' => $author->bio,
            'company' => $author->company,
            'location' => $author->location,
            'website' => $author->website,
            'github_url' => 'https://github.com/octocat',
            'html_url' => route('user.show', $author),
            'feed_url' => route('user-feed.show', $author),
            'created_at' => now()->toIso8601ZuluString(),
            'live' => null,
            'lane' => $author->lane(),
        ],
        'body_segments' => [['type' => 'text', 'text' => 'It was DNS.']],
        'preview_segments' => null,
        'mentions' => [],
        'status' => 'approved',
        'is_pinned' => false,
        'starred' => false,
        'pasteis_count' => 2,
        'pasteis_diamond_count' => 0,
        'pasteis_frosted_count' => 0,
        'deleted_at' => null,
        'quoted_commit_id' => null,
        'quoted_commit' => null,
        'poll' => null,
        'guild_mentions' => [],
    ]);

    $response->assertJsonPath('links.next', null)
        ->assertJsonPath('meta.next_cursor', null)
        ->assertJsonPath('meta.per_page', 20);
});

it('sends the excerpt the web shows of a long commit in a list', function (): void {
    $long = Commit::factory()->create(['body' => str_repeat('It was DNS. ', 100)]);

    $response = signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'latest'));

    $response->assertOk()
        ->assertJsonPath('data.0.id', $long->id)
        ->assertJsonPath('data.0.body', $long->body)
        ->assertJsonPath('data.0.body_segments', resolve(CommitBodies::class)->segments($long->body)['body_segments'])
        ->assertJsonPath('data.0.preview_segments', resolve(CommitBodies::class)->segments($long->body)['preview_segments']);

    expect($response->json('data.0.preview_segments'))->not->toBeNull();
});

it('shows what the web shows on a commit', function (): void {
    $author = User::factory()->create(['handle' => 'octocat', 'preferred_lane' => 4]);
    $linkPreview = LinkPreview::factory()->fetched()->create(['url' => 'https://laravel.com']);
    $commit = Commit::factory()->for($author)->for($linkPreview)->create(['body' => 'Ask @NunoMaduro about https://laravel.com']);
    $image = CommitImage::factory()->for($commit)->create(['width' => 640, 'height' => 480]);
    $commit->stars()->attach([$this->user->id, User::factory()->create()->id]);
    $author->forceFill(['pinned_commit_id' => $commit->id])->save();

    $response = signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'latest'));

    $response->assertOk()
        ->assertJsonPath('data.0.stars_count', 2)
        ->assertJsonPath('data.0.starred', true)
        ->assertJsonPath('data.0.is_pinned', true)
        ->assertJsonPath('data.0.mentions', [['handle' => 'NunoMaduro', 'offset' => 4, 'length' => 11, 'kind' => 'user', 'id' => null]])
        ->assertJsonPath('data.0.link_preview', [
            'url' => 'https://laravel.com',
            'title' => $linkPreview->title,
            'description' => $linkPreview->description,
            'image_url' => $linkPreview->image_url,
            'site_name' => $linkPreview->site_name,
            'is_pending' => false,
            'embed' => null,
        ])
        ->assertJsonPath('data.0.images', [[
            'id' => $image->id,
            'width' => 640,
            'height' => 480,
            'description' => null,
            'url' => route('commit-image.show', $image),
        ]])
        ->assertJsonPath('data.0.author.lane', 4);
});

it('tells on each commit whether its author is live', function (): void {
    $this->freezeSecond();

    $streamer = User::factory()->create([
        'live_platform' => LivePlatform::Twitch,
        'live_url' => 'https://www.twitch.tv/octocat',
        'live_ends_at' => now()->addHour(),
    ]);
    $live = Commit::factory()->for($streamer)->create(['created_at' => now()]);
    $offline = Commit::factory()->create(['created_at' => now()->subMinute()]);

    $response = signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'latest'));

    $response->assertOk()
        ->assertJsonPath('data.0.id', $live->id)
        ->assertJsonPath('data.0.author.live', [
            'platform' => 'twitch',
            'url' => 'https://www.twitch.tv/octocat',
            'thumbnail_url' => 'https://static-cdn.jtvnw.net/previews-ttv/live_user_octocat-1280x720.jpg',
            'ends_at' => now()->addHour()->toIso8601ZuluString(),
        ])
        ->assertJsonPath('data.1.id', $offline->id)
        ->assertJsonPath('data.1.author.live', null);
});

it('only shows the saves and stars of the user', function (): void {
    $commit = Commit::factory()->create();
    $commit->stars()->attach(User::factory()->create());

    $response = signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'latest'));

    $response->assertOk()
        ->assertJsonPath('data.0.id', $commit->id)
        ->assertJsonPath('data.0.stars_count', 1)
        ->assertJsonPath('data.0.starred', false);
});

it('lists the commits of the users followed and the user', function (): void {
    $followed = User::factory()->create();
    $this->user->following()->attach($followed);

    $mine = Commit::factory()->for($this->user)->create(['created_at' => now()->subMinute()]);
    $theirs = Commit::factory()->for($followed)->create();
    Commit::factory()->create();

    $response = signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'following'));

    $response->assertOk()
        ->assertJsonCount(2, 'data')
        ->assertJsonPath('data.0.id', $theirs->id)
        ->assertJsonPath('data.1.id', $mine->id);
});

it('leaves deleted commits out of the log', function (): void {
    $kept = Commit::factory()->create();
    Commit::factory()->for($this->user)->create()->delete();

    $deleted = Commit::factory()->create(['created_at' => now()->subMinute()]);
    Commit::factory()->for($deleted, 'parent')->create();
    $deleted->delete();

    $response = signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'latest'));

    $response->assertOk()
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('data.0.id', $kept->id);
});

it('lists commits 20 at a time with a cursor to the next page', function (): void {
    Commit::factory()->count(22)
        ->state(new Sequence(fn (Sequence $sequence): array => [
            'body' => "Commit {$sequence->index}",
            'created_at' => now()->subMinutes($sequence->index),
        ]))
        ->create();

    $first = signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'latest'));

    $first->assertOk()
        ->assertJsonCount(20, 'data')
        ->assertJsonPath('data.0.body', 'Commit 0')
        ->assertJsonPath('data.19.body', 'Commit 19');

    $second = signedApiRequest($this->keyPair, 'GET', route('api-log.show', ['latest', 'cursor' => $first->json('meta.next_cursor')]));

    $second->assertOk()
        ->assertJsonCount(2, 'data')
        ->assertJsonPath('data.0.body', 'Commit 20')
        ->assertJsonPath('data.1.body', 'Commit 21')
        ->assertJsonPath('meta.next_cursor', null);
});

it('shows as many reply previews as the client asks for, newest first', function (): void {
    $commit = Commit::factory()->create(['created_at' => now()->subHour()]);
    $replies = Commit::factory()->for($commit, 'parent')->count(4)
        ->state(new Sequence(fn (Sequence $sequence): array => ['created_at' => now()->subMinutes(10 - $sequence->index)]))
        ->create();

    $response = signedApiRequest($this->keyPair, 'GET', route('api-log.show', ['latest', 'replies_per_page' => 3]));

    $response->assertOk()
        ->assertJsonPath('data.0.reply_preview.data.*.id', [$replies[3]->id, $replies[2]->id, $replies[1]->id]);

    expect($response->json('data.0.reply_preview.next_cursor'))->toBeString();
});

it('shows one reply preview when the client asks for a count the web does not offer', function (string $count): void {
    $commit = Commit::factory()->create(['created_at' => now()->subHour()]);
    Commit::factory()->for($commit, 'parent')->count(4)->create();

    $response = signedApiRequest($this->keyPair, 'GET', route('api-log.show', ['latest', 'replies_per_page' => $count]));

    $response->assertOk()->assertJsonCount(1, 'data.0.reply_preview.data');
})->with(['7', '3abc']);

it('does not query each commit or author', function (): void {
    Queue::fake([DetectCommitLanguage::class]);
    signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'latest'))->assertOk();

    $queries = function (): int {
        DB::flushQueryLog();
        DB::enableQueryLog();

        signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'latest'))->assertOk();

        return count(DB::getQueryLog());
    };

    Commit::factory()->count(2)->create();
    $few = $queries();

    Commit::factory()->count(8)->create();

    expect($queries())->toBe($few);
});

it('returns not found for unknown logs', function (string $log): void {
    $response = signedApiRequest($this->keyPair, 'GET', "api/v1/log/{$log}");

    $response->assertNotFound();
})->with(['unknown', 'everyone']);

it('ranks the trending log like the web', function (): void {
    $starred = Commit::factory()->create(['body' => 'Starred', 'created_at' => now()->subHour()]);
    $starred->stars()->attach(User::factory()->create());
    resolve(UpdateCommitHotScores::class)->handle([$starred->id]);
    $newer = Commit::factory()->create(['body' => 'Newer']);

    signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'trending'))
        ->assertOk()
        ->assertJsonPath('data.*.id', [$starred->id, $newer->id])
        ->assertJsonPath('log', 'trending')
        ->assertJsonPath('is_ranked', true)
        ->assertJsonMissingPath('new_commits_count');

    signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'latest'))
        ->assertOk()
        ->assertJsonPath('data.*.id', [$newer->id, $starred->id])
        ->assertJsonPath('log', 'latest')
        ->assertJsonPath('is_ranked', false);
});

it('pages through the trending log in its ranking', function (): void {
    $commits = Commit::factory()->count(22)
        ->sequence(fn (Sequence $sequence): array => ['hot_score' => 100 - $sequence->index])
        ->create();

    $first = signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'trending'));

    $first->assertOk()->assertJsonPath('data.*.id', $commits->take(20)->pluck('id')->all());

    signedApiRequest($this->keyPair, 'GET', route('api-log.show', ['trending', 'cursor' => $first->json('meta.next_cursor')]))
        ->assertOk()
        ->assertJsonPath('data.*.id', $commits->slice(20)->pluck('id')->values()->all())
        ->assertJsonPath('meta.next_cursor', null);
});

it('draws the trending log anew on each request', function (): void {
    config(['trending.temperature' => 0.5]);
    Commit::factory()->count(10)->create(['created_at' => now()]);

    $draw = fn (): array => signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'trending'))->json('data.*.id');

    expect($draw())->not->toBe($draw());
});

it('keeps the draw of the trending log while it pages', function (): void {
    config(['trending.temperature' => 0.5]);
    $commits = Commit::factory()->count(25)->sequence(
        fn (Sequence $sequence): array => ['created_at' => now()->subMinutes($sequence->index)],
    )->create();

    $first = signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'trending'));
    $second = signedApiRequest($this->keyPair, 'GET', route('api-log.show', ['trending', 'cursor' => $first->json('meta.next_cursor')]));

    expect([...$first->json('data.*.id'), ...$second->json('data.*.id')])->toEqualCanonicalizing($commits->modelKeys())
        ->and($second->json('meta.next_cursor'))->toBeNull();
});

it('counts no newer commits on the trending log, like the web', function (): void {
    $seen = Commit::factory()->create(['created_at' => now()->subMinute(), 'hot_score' => 10]);
    Commit::factory()->create();

    signedApiRequest($this->keyPair, 'GET', route('api-log.show', ['trending', 'since' => $seen->id]))
        ->assertOk()
        ->assertJsonPath('new_commits_count', 0);
});

it('counts the commits newer than the one seen on a log in time order', function (string $log): void {
    $this->user->following()->attach($followed = User::factory()->create());
    $seen = Commit::factory()->for($followed)->create(['created_at' => now()->subMinute()]);
    Commit::factory()->for($followed)->create();

    signedApiRequest($this->keyPair, 'GET', route('api-log.show', [$log, 'since' => $seen->id]))
        ->assertOk()
        ->assertJsonPath('new_commits_count', 1);
})->with(['following', 'latest']);

it('validates the commit the user has seen', function (): void {
    signedApiRequest($this->keyPair, 'GET', route('api-log.show', ['trending', 'since' => 'abc']))
        ->assertUnprocessable()
        ->assertJsonValidationErrors('since');
});

it('leaves out muted people and people across a block on every log, as the web does', function (Log $log): void {
    $muted = User::factory()->create();
    $blocked = User::factory()->create();
    $blocker = User::factory()->create();
    $this->user->following()->attach([$muted->id, $blocked->id, $blocker->id]);
    $this->user->muting()->attach($muted);
    $this->user->blocking()->attach($blocked);
    $blocker->blocking()->attach($this->user);

    $mine = Commit::factory()->for($this->user)->create();
    Commit::factory()->for($muted)->create();
    Commit::factory()->for($blocked)->create();
    Commit::factory()->for($blocker)->create();

    signedApiRequest($this->keyPair, 'GET', route('api-log.show', $log))
        ->assertOk()
        ->assertJsonPath('data.*.id', [$mine->id]);
})->with(Log::cases());

it('suggests commits on an empty following log, as the web does', function (): void {
    $suggested = Commit::factory()->create();

    signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'following'))
        ->assertOk()
        ->assertJsonCount(0, 'data')
        ->assertJsonPath('suggestions.*.id', [$suggested->id])
        ->assertJsonPath('suggestions.0.author.id', $suggested->user_id);

    $this->user->following()->attach($suggested->user);

    signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'following'))
        ->assertOk()
        ->assertJsonPath('suggestions', []);

    signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'latest'))
        ->assertOk()
        ->assertJsonPath('suggestions', []);
});

it('rejects requests that are not signed', function (): void {
    $this->getJson(route('api-log.show', 'latest'))->assertUnauthorized();
});

it('says which joined guild brought a commit into the following log, as the web does', function (): void {
    resolve(Features::class)->update(Feature::Guilds, true, adminOnly: false);
    $rust = Guild::factory()->create(['handle' => 'rust']);
    $rust->members()->attach($this->user, ['joined_at' => now()]);
    $this->user->following()->attach($followed = User::factory()->create());

    $board = Commit::factory()->for($rust)->create(['created_at' => now()->subMinutes(3)]);
    $hashtag = Commit::factory()->create(['body' => 'Learning #RuSt', 'created_at' => now()->subMinutes(2)]);
    $theirs = Commit::factory()->for($followed)->create(['body' => 'Shipping #rust', 'created_at' => now()->subMinute()]);
    $mine = Commit::factory()->for($this->user)->create(['body' => 'My #rust']);

    $data = collect(signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'following'))->assertOk()->json('data'))->keyBy('id');

    expect($data->keys()->all())->toBe([$mine->id, $theirs->id, $hashtag->id, $board->id])
        ->and($data[$board->id]['joined_guild'])->toBe('rust')
        ->and($data[$hashtag->id]['joined_guild'])->toBe('rust')
        ->and($data[$theirs->id])->toHaveKey('joined_guild', null)
        ->and($data[$mine->id])->toHaveKey('joined_guild', null);
});

it('leaves a muted guild out of the following log, naming no guild on what is left', function (): void {
    resolve(Features::class)->update(Feature::Guilds, true, adminOnly: false);
    $rust = Guild::factory()->create(['handle' => 'rust']);
    $rust->members()->attach($this->user, ['joined_at' => now(), 'muted_at' => now()]);
    Commit::factory()->for($rust)->create();
    Commit::factory()->create(['body' => 'Learning #rust']);
    $mine = Commit::factory()->for($this->user)->create(['created_at' => now()->subMinute()]);

    $response = signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'following'))
        ->assertOk()
        ->assertJsonPath('data.*.id', [$mine->id]);

    expect($response->json('data.0'))->toHaveKey('joined_guild', null);
});

it('names no joined guild on the trending and latest logs', function (string $log): void {
    resolve(Features::class)->update(Feature::Guilds, true, adminOnly: false);
    Guild::factory()->create(['handle' => 'rust'])->members()->attach($this->user, ['joined_at' => now()]);
    Commit::factory()->create(['body' => 'Learning #rust']);

    $response = signedApiRequest($this->keyPair, 'GET', route('api-log.show', $log))->assertOk()->assertJsonCount(1, 'data');

    expect($response->json('data.0'))->not->toHaveKey('joined_guild');
})->with(['trending', 'latest']);

it('names no joined guild once guilds are off', function (): void {
    resolve(Features::class)->update(Feature::Guilds, true, adminOnly: false);
    $rust = Guild::factory()->create(['handle' => 'rust']);
    $rust->members()->attach($this->user, ['joined_at' => now()]);
    $this->user->following()->attach($followed = User::factory()->create());
    $theirs = Commit::factory()->for($followed)->create(['body' => 'Shipping #rust', 'created_at' => now()->subMinute()]);
    $hashtag = Commit::factory()->create(['body' => 'Learning #rust']);

    signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'following'))
        ->assertOk()
        ->assertJsonPath('data.*.id', [$hashtag->id, $theirs->id])
        ->assertJsonPath('data.0.joined_guild', 'rust');

    resolve(Features::class)->update(Feature::Guilds, false);

    $response = signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'following'))
        ->assertOk()
        ->assertJsonPath('data.*.id', [$theirs->id]);

    expect($response->json('data.0'))->toHaveKey('joined_guild', null);
});

it('does not query each commit or guild on the following log', function (): void {
    Queue::fake([DetectCommitLanguage::class]);
    resolve(Features::class)->update(Feature::Guilds, true, adminOnly: false);
    $rust = Guild::factory()->create(['handle' => 'rust']);
    $rust->members()->attach($this->user, ['joined_at' => now()]);
    signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'following'))->assertOk();

    $queries = function (): int {
        DB::flushQueryLog();
        DB::enableQueryLog();

        signedApiRequest($this->keyPair, 'GET', route('api-log.show', 'following'))->assertOk();

        return count(DB::getQueryLog());
    };

    Commit::factory()->for($rust)->create();
    Commit::factory()->create(['body' => 'Learning #rust']);
    $few = $queries();

    Commit::factory()->for($rust)->count(4)->create();
    Commit::factory()->count(4)->create(['body' => 'Learning #rust']);

    expect($queries())->toBe($few);
});
