# Release

An annotated tag `v<version>` on a green commit of `master` starts `.github/workflows/release.yml`, which calls the
organisation's reusable plugin release workflow at `676c58ee37ae4d3661ffca68150f37bfe84adabc`.

## What the tag does

On a green commit of `master`, the workflow:

1. checks that the tag is on `master` and names the package's version;
2. runs plugin-kit's conformance check against the committed `dist/` and packs the tarball;
3. writes `SHA256SUMS` with bare file names and checks the files against it;
4. creates a non-draft GitHub Release with the tarball, `conformance.json` and `SHA256SUMS`.

Releases are unsigned by default (decision 0034); the sums are the check.

## Install a release

`v0.0.0-beta.4` is a beta release for OpenCode 2.6.7. Install it with:

```sh
opencode plugin add github:we-the-rebel-alliance/linear-plugin#v0.0.0-beta.4
```

While the plugin is `0.x`, a minor release may break. Only the latest release is supported.
