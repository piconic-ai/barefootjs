---
"@barefootjs/blade": patch
---

Blade: the PHP backend now accepts `illuminate/view` 13 as well as 12.

`barefootjs/blade` required `illuminate/view ^12.0`, so an app on Laravel 13 could not `composer require` it. The constraint is now `^12.0 || ^13.0`, and CI renders the Blade backend against both majors.
