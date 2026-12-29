<?php

declare(strict_types=1);

use App\Actions\CreateProfileOpenGraphImage;
use App\Actions\CreateUserOpenGraphImage;
use App\Models\Organization;
use App\Models\Profile;
use App\Models\User;
use App\Services\OpenGraphCanvas;
use Illuminate\Process\PendingProcess;
use Illuminate\Support\Facades\Process;

it('draws the avatar of an organization square, where a person is round', function (): void {
    $organization = Organization::factory()->create(['avatar_url' => null, 'bio' => null]);
    $user = User::factory()->create(['avatar_url' => null, 'bio' => null]);

    $organizationImage = imagecreatefromstring(resolve(CreateProfileOpenGraphImage::class)->handle($organization));
    $userImage = imagecreatefromstring(resolve(CreateUserOpenGraphImage::class)->handle($user));

    expect($organizationImage)->toBeInstanceOf(GdImage::class)
        ->and($userImage)->toBeInstanceOf(GdImage::class)
        ->and(imagecolorat($organizationImage, 204, 162))->toBe(OpenGraphCanvas::PRIMARY)
        ->and(imagecolorat($userImage, 204, 162))->toBe(0xF6F7F8);
});

it('draws the rail in the blue of /dev/null while the admins chose no lane', function (): void {
    $organization = Organization::factory()->create(['avatar_url' => null, 'bio' => null]);

    $image = imagecreatefromstring(resolve(CreateProfileOpenGraphImage::class)->handle($organization));

    expect($image)->toBeInstanceOf(GdImage::class)
        ->and(imagecolorat($image, OpenGraphCanvas::RAIL_X, 440))->toBe(OpenGraphCanvas::PRIMARY);
});

it('draws the rail in the lane the admins chose, drawing it again once they change it', function (): void {
    $organization = Organization::factory()->create(['avatar_url' => null, 'bio' => null, 'preferred_lane' => 1]);
    $action = resolve(CreateProfileOpenGraphImage::class);

    $palette = imagecreatefromstring($action->handle($organization));
    $organization->update(['preferred_lane' => null, 'lane_color' => '#1a2b3c']);
    $custom = imagecreatefromstring($action->handle($organization));

    expect($palette)->toBeInstanceOf(GdImage::class)
        ->and($custom)->toBeInstanceOf(GdImage::class)
        ->and(imagecolorat($palette, OpenGraphCanvas::RAIL_X, 440))->toBe(0x2F9E44)
        ->and(imagecolorat($custom, OpenGraphCanvas::RAIL_X, 440))->toBe(0x1A2B3C);
});

it('fits descriptions that would overflow the card', function (): void {
    $organization = Organization::factory()->create([
        'avatar_url' => null,
        'bio' => str_repeat('The PHP framework for web artisans, shipping before lunch. ', 4),
    ]);

    $image = resolve(CreateProfileOpenGraphImage::class)->handle($organization);

    expect(array_slice((array) getimagesizefromstring($image), 0, 2))->toBe([1200, 630]);
});

it('draws an unclaimed developer round, with a grey rail and what they are missing', function (): void {
    $profile = Profile::factory()->create(['avatar_url' => null, 'bio' => null]);

    $image = imagecreatefromstring(resolve(CreateProfileOpenGraphImage::class)->handle($profile));

    expect($image)->toBeInstanceOf(GdImage::class)
        ->and(imagecolorat($image, OpenGraphCanvas::RAIL_X, 440))->toBe(OpenGraphCanvas::INK_MUTED)
        ->and(imagecolorat($image, 204, 162))->toBe(0xF6F7F8);
});

it('serves a cached preview and sends changed text only through standard input', function (): void {
    $profile = Profile::factory()->create(['avatar_url' => null]);
    $action = resolve(CreateProfileOpenGraphImage::class);
    $image = $action->handle($profile);

    Process::fake();
    expect($action->handle($profile))->toBe($image);
    Process::assertNothingRan();

    $profile->bio = 'A different bio';

    expect(fn (): string => $action->handle($profile))->toThrow(RuntimeException::class, 'Unable to render the link preview.');
    Process::assertRan(fn (PendingProcess $process): bool => str_contains($process->input, $profile->bio)
        && ! str_contains(implode(' ', $process->command), $profile->bio));
});

it('does not cache a failed or incomplete render', function (int $exitCode, string $output): void {
    $profile = Profile::factory()->create(['avatar_url' => null, 'handle' => 'retry-preview']);
    $action = resolve(CreateProfileOpenGraphImage::class);

    Process::fake(['*' => Process::result(output: $output, exitCode: $exitCode)]);

    expect(fn (): string => $action->handle($profile))->toThrow(RuntimeException::class, 'Unable to render the link preview.');
    expect(fn (): string => $action->handle($profile))->toThrow(RuntimeException::class, 'Unable to render the link preview.');

    Process::assertRanTimes(fn (PendingProcess $process): bool => str_contains($process->input, $profile->handle), 2);
})->with([
    'renderer failure' => [1, ''],
    'truncated image' => [0, "\x89PNG\r\n\x1a\npartial"],
]);
