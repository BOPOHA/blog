# Blog

The Hugo site is served at `https://blog.vorona.me/` through CloudFront and
a private S3 bucket. Infrastructure is in `BOPOHA/bopoha-infra`.

## Local build

```sh
git submodule update --init --recursive
node --test tests/regional-consent.test.mjs
hugo --minify
```

Use `hugo server -D` for local authoring. New posts remain single Markdown
files under `content/posts/`. Follow `AGENTS.md`.

## Analytics consent

The footer override removes the theme's direct Google Analytics loader.
The browser starts with analytics and advertising denied. It loads the
Google tag only after acceptance or an allowed regional default.
Global Privacy Control and saved rejection disable analytics everywhere.
A failed `/privacy-region` lookup or blocked storage requires acceptance.
Use the footer Privacy settings control to change your choice.

The CloudFront endpoint uses the shared infrastructure policy. Do not copy
country rules into JavaScript. Keep `content/privacy.md` consistent with
the deployed policy. The theme submodule remains unchanged.

## Deployment

The workflow `.github/workflows/gh-pages.yml` now deploys to the CDN.
Pull requests build and test. Main pushes and manual main runs deploy
through the production environment, which permits only main.

The environment supplies `AWS_DEPLOY_ROLE_ARN`, `S3_BUCKET`, and
`CF_DISTRIBUTION_ID`. Repository variables supply `AWS_REGION`,
`HUGO_VERSION`, `HUGO_EXTENDED`, `BUILD_OUTPUT_DIR`, and `DEPLOY_ENVIRONMENT`.
The infrastructure deployment stack manages these settings. GitHub OIDC supplies temporary AWS credentials.
No AWS access key is stored in GitHub. The job uploads `public/` and
invalidates the CDN. Generated files use revalidation cache headers.

The old GitHub Pages branch remains available during DNS migration.
It is not the publication target for new main builds.
