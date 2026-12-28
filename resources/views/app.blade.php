<!DOCTYPE html>
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}" @class(['dark' => ($appearance ?? 'system') == 'dark'])@isset($autoEventTheme) data-auto-event-theme="{{ $autoEventTheme }}"@endisset @isset($eventTheme) data-event-theme="{{ $eventTheme }}"@endisset>
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
        @if (! config('app.service_worker_enabled'))
            <meta name="service-worker" content="disabled">
        @endif
        <meta name="description" content="{{ $preview['description'] ?? 'A social network for developers. Sign in with GitHub. Commit messages to the log. Talk with other devs.' }}">
        @if (($appearance ?? 'system') === 'system')
            <meta name="theme-color" content="#f6f7f8" media="(prefers-color-scheme: light)">
            <meta name="theme-color" content="#111112" media="(prefers-color-scheme: dark)">
        @else
            <meta name="theme-color" content="{{ $appearance === 'dark' ? '#111112' : '#f6f7f8' }}">
        @endif

        @isset($preview)
            <meta name="robots" content="{{ $preview['robots'] }}">
            <link rel="canonical" href="{{ $preview['url'] }}">
            <meta property="og:type" content="{{ $preview['type'] }}">
            <meta property="og:site_name" content="/dev/null">
            <meta property="og:title" content="{{ $preview['title'] }}">
            <meta property="og:description" content="{{ $preview['description'] }}">
            <meta property="og:url" content="{{ $preview['url'] }}">
            @foreach ($preview['images'] as $image)
                <meta property="og:image" content="{{ $image['url'] }}">
@isset($image['type'])
                <meta property="og:image:type" content="{{ $image['type'] }}">
@endisset
@isset($image['width'], $image['height'])
                <meta property="og:image:width" content="{{ $image['width'] }}">
                <meta property="og:image:height" content="{{ $image['height'] }}">
@endisset
                <meta property="og:image:alt" content="{{ $image['alt'] }}">
            @endforeach
            @isset($preview['publishedAt'])
                <meta property="article:published_time" content="{{ $preview['publishedAt'] }}">
                <meta property="article:author" content="{{ $preview['author'] }}">
            @endisset
            @isset($preview['handle'])
                <meta property="profile:username" content="{{ $preview['handle'] }}">
            @endisset
            <meta name="twitter:card" content="summary_large_image">
            <meta name="twitter:title" content="{{ $preview['title'] }}">
            <meta name="twitter:description" content="{{ $preview['description'] }}">
            <meta name="twitter:image" content="{{ $preview['images'][0]['url'] }}">
            <meta name="twitter:image:alt" content="{{ $preview['images'][0]['alt'] }}">
            @isset($preview['feed'])
                <link rel="alternate" type="application/atom+xml" title="{{ $preview['feed']['title'] }}" href="{{ $preview['feed']['url'] }}">
            @endisset
            @isset($preview['structuredData'])
                <script type="application/ld+json">@json($preview['structuredData'], JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)</script>
            @endisset
        @else
            @isset($robots)
                <meta name="robots" content="{{ $robots }}">
            @endisset
            <meta property="og:type" content="website">
            <meta property="og:site_name" content="/dev/null">
            <meta property="og:title" content="/dev/null">
            <meta property="og:description" content="A social network for developers. Sign in with GitHub. Commit messages to the log. Talk with other devs.">
            <meta property="og:image" content="{{ url('/og.png') }}">
            <meta property="og:image:width" content="1200">
            <meta property="og:image:height" content="630">
            <meta name="twitter:card" content="summary_large_image">
        @endisset

        {{-- Inline script to detect system dark mode preference and apply it immediately --}}
        <script>
            (function() {
                const appearance = '{{ $appearance ?? "system" }}';

                if (appearance === 'system') {
                    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;

                    if (prefersDark) {
                        document.documentElement.classList.add('dark');
                    }
                }
            })();
        </script>

        {{-- Inline style to set the HTML background color based on our theme in app.css --}}
        <style>
            html {
                background-color: #f6f7f8;
                color-scheme: light;
            }

            html.dark {
                background-color: #111112;
                color-scheme: dark;
            }

            html[data-event-theme='halloween'] {
                background-color: #fbf5ee;
            }

            html[data-event-theme='halloween'].dark {
                background-color: #120c14;
            }

            html[data-event-theme='christmas'] {
                background-color: #f8f6f1;
            }

            html[data-event-theme='christmas'].dark {
                background-color: #0e1512;
            }

            html[data-event-theme='newyear'] {
                background-color: #faf7ef;
            }

            html[data-event-theme='newyear'].dark {
                background-color: #0b0d17;
            }
        </style>

        <link rel="icon" href="/favicon.ico" sizes="any">
        <link rel="icon" href="/favicon.svg" type="image/svg+xml">
        <link rel="apple-touch-icon" href="/apple-touch-icon.png">
        <link rel="manifest" href="/site.webmanifest">

        {{-- Installed as an app: no browser chrome, and a status bar in the page's colors --}}
        <meta name="application-name" content="/dev/null">
        <meta name="mobile-web-app-capable" content="yes">
        <meta name="apple-mobile-web-app-capable" content="yes">
        <meta name="apple-mobile-web-app-title" content="/dev/null">
        <meta name="apple-mobile-web-app-status-bar-style" content="default">

        @fonts

        @production
            <!-- Fathom - beautiful, simple website analytics -->
            <script src="https://cdn.usefathom.com/script.js" data-site="{{ config('services.fathom.site_id') }}" defer></script>
            <!-- / Fathom -->

            <script defer data-domain="dev-null.sh" data-site="01a2aa60-a50d-78ab-8e85-4bc53ca5111a" src="https://analytics.everfold.app/script.js"></script>
        @endproduction

        @viteReactRefresh
        @vite(['resources/js/app.tsx', "resources/js/pages/{$page['component']}.tsx"])
        {{-- Inline Blade components append a view search path on every Octane request. --}}
        @inertiaHead
        @unless (app(\Inertia\Ssr\SsrState::class)->response)
            <title>{{ $preview['title'] ?? config('app.name') }}</title>
        @endunless
    </head>
    <body class="font-sans antialiased">
        <div class="pwa-status-bar" aria-hidden="true"></div>
        @inertia
    </body>
</html>
