<!doctype html>
<html
  lang="pt-BR"
  data-aether-language="glass"
  data-aether-theme="dark"
  data-aether-density="comfortable"
>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{{ config('app.name') }}</title>
    @vite(['resources/css/app.css', 'resources/js/app.js'])
  </head>
  <body>
    @yield('content')
  </body>
</html>
