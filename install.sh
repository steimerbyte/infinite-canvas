#!/usr/bin/env bash
set -euo pipefail

usage() {
    cat <<'EOF'
Infinite Canvas installer (CLI local edition)

Usage:
  ./install.sh [options]

Options:
  --no-desktop   Skip installing the desktop entry and icon
  --help, -h     Show this help

Description:
  Checks the toolchain (Node.js >= 22, pnpm 12.6.0 via npx/pnpm/corepack),
  installs workspace dependencies, builds the CLI and UI, deploys a
  self-contained app to $XDG_DATA_HOME/infinite-canvas/app
  (default: ~/.local/share/infinite-canvas/app), and installs the launcher
  to ~/.local/bin/infinite-canvas. Without --no-desktop it also installs
  a desktop entry and icon. No system services or autostart entries are created.

Environment:
  HOME, XDG_DATA_HOME, and TMPDIR may be overridden (useful for testing).
EOF
}

die() {
    printf 'Error: %s\n' "$*" >&2
    exit 1
}

NO_DESKTOP=0
while [[ $# -gt 0 ]]; do
    case "$1" in
        --no-desktop)
            NO_DESKTOP=1
            ;;
        --help|-h)
            usage
            exit 0
            ;;
        *)
            printf 'Error: unknown option: %s\n\n' "$1" >&2
            usage >&2
            exit 2
            ;;
    esac
    shift
done

REPO_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

if [[ ! -f "$REPO_DIR/pnpm-workspace.yaml" || ! -f "$REPO_DIR/apps/cli/package.json" || ! -f "$REPO_DIR/apps/cli/build.mjs" ]]; then
    printf 'Error: install.sh must be run from the Infinite Canvas repository checkout.\n' >&2
    printf 'Run from the repository checkout: git clone https://github.com/steimerbyte/infinite-canvas.git && cd infinite-canvas && ./install.sh\n' >&2
    exit 1
fi

if ! command -v node >/dev/null 2>&1; then
    PATH="$HOME/.local/bin:$PATH"
    export PATH
fi
if ! command -v node >/dev/null 2>&1; then
    die "Node.js >= 22 is required, but 'node' was not found in PATH or \$HOME/.local/bin."
fi

NODE_BIN="$(command -v node)"
case "$NODE_BIN" in
    /*) ;;
    *) NODE_BIN="$(cd -- "$(dirname -- "$NODE_BIN")" && pwd)/$(basename -- "$NODE_BIN")" ;;
esac

NODE_VERSION_RAW="$("$NODE_BIN" --version 2>/dev/null || true)"
NODE_VERSION="${NODE_VERSION_RAW#v}"
NODE_MAJOR="${NODE_VERSION%%.*}"
if ! [[ "$NODE_MAJOR" =~ ^[0-9]+$ ]] || (( NODE_MAJOR < 22 )); then
    die "Node.js >= 22 is required (found: ${NODE_VERSION_RAW:-unknown}). Install Node.js 22 or newer and retry."
fi

if command -v npx >/dev/null 2>&1; then
    PNPM_CMD=(npx -y pnpm@12.6.0)
elif command -v pnpm >/dev/null 2>&1; then
    PNPM_CMD=(pnpm)
elif command -v corepack >/dev/null 2>&1; then
    PNPM_CMD=(corepack pnpm)
else
    die "pnpm is required, but none of npx, pnpm, or corepack was found in PATH."
fi

DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
APP_DIR="$DATA_HOME/infinite-canvas/app"
BIN_DIR="$HOME/.local/bin"
ICON_DIR="$DATA_HOME/icons/hicolor/scalable/apps"
APPS_DIR="$DATA_HOME/applications"
LAUNCHER="$BIN_DIR/infinite-canvas"

STAGE=""
TMP_LAUNCHER=""
TMP_LAUNCHER_NEW=""
DESKTOP_TMP=""
DESKTOP_NEW=""

cleanup() {
    local path
    for path in "$STAGE" "$TMP_LAUNCHER" "$TMP_LAUNCHER_NEW" "$DESKTOP_TMP" "$DESKTOP_NEW"; do
        if [[ -n "$path" && -e "$path" ]]; then
            rm -rf -- "$path"
        fi
    done
}
trap cleanup EXIT

desktop_quote() {
    local value="$1"
    local escaped
    if [[ "$value" =~ ^[A-Za-z0-9_./:@%+,=-]+$ ]]; then
        printf '%s' "$value"
        return
    fi
    escaped="$(printf '%s' "$value" | sed 's/[\\"`$]/\\&/g')"
    printf '"%s"' "$escaped"
}

printf '==> Installing dependencies in %s\n' "$REPO_DIR"
cd "$REPO_DIR"
"${PNPM_CMD[@]}" install --frozen-lockfile

printf '==> Building CLI and UI\n'
"${PNPM_CMD[@]}" run build:cli

printf '==> Deploying application to %s\n' "$APP_DIR"
mkdir -p "$DATA_HOME/infinite-canvas"
STAGE="$(mktemp -d "${TMPDIR:-/tmp}/infinite-canvas-install.XXXXXX")"
"${PNPM_CMD[@]}" --filter @basketikun/infinite-canvas deploy --prod "$STAGE"

rm -rf -- "$APP_DIR.prev"
if [[ -e "$APP_DIR" || -L "$APP_DIR" ]]; then
    mv -- "$APP_DIR" "$APP_DIR.prev"
fi
if ! mv -- "$STAGE" "$APP_DIR"; then
    if [[ -e "$APP_DIR.prev" || -L "$APP_DIR.prev" ]]; then
        mv -- "$APP_DIR.prev" "$APP_DIR"
    fi
    die "Failed to move the staged deployment into $APP_DIR."
fi
STAGE=""
rm -rf -- "$APP_DIR.prev"

printf '==> Installing launcher to %s\n' "$LAUNCHER"
mkdir -p "$BIN_DIR"
TMP_LAUNCHER="$(mktemp "${BIN_DIR}/.infinite-canvas-launcher.XXXXXX")"
{
    printf '#!/usr/bin/env bash\n'
    printf 'set -euo pipefail\n'
    printf 'exec %q %q "$@"\n' "$NODE_BIN" "$APP_DIR/dist/index.js"
} > "$TMP_LAUNCHER"
TMP_LAUNCHER_NEW="$(mktemp "${BIN_DIR}/.infinite-canvas-launcher-new.XXXXXX")"
install -m 755 "$TMP_LAUNCHER" "$TMP_LAUNCHER_NEW"
mv -f -- "$TMP_LAUNCHER_NEW" "$LAUNCHER"
TMP_LAUNCHER_NEW=""
rm -f -- "$TMP_LAUNCHER"
TMP_LAUNCHER=""

if [[ "$NO_DESKTOP" -eq 0 ]]; then
    printf '==> Installing desktop entry\n'
    ICON_SRC="$REPO_DIR/packages/workbench/public/logo.svg"
    HAVE_ICON=0
    if [[ -f "$ICON_SRC" ]]; then
        mkdir -p "$ICON_DIR"
        install -m 644 "$ICON_SRC" "$ICON_DIR/infinite-canvas.svg"
        HAVE_ICON=1
    fi

    mkdir -p "$APPS_DIR"
    EXEC_VALUE="$(desktop_quote "$LAUNCHER")"
    DESKTOP_TMP="$(mktemp "${APPS_DIR}/.infinite-canvas-desktop.XXXXXX")"
    {
        printf '[Desktop Entry]\n'
        printf 'Type=Application\n'
        printf 'Name=Infinite Canvas\n'
        printf 'Comment=Open-source workbench for image creation\n'
        printf 'Exec=%s serve --open\n' "$EXEC_VALUE"
        if [[ "$HAVE_ICON" -eq 1 ]]; then
            printf 'Icon=infinite-canvas\n'
        fi
        printf 'Terminal=true\n'
        printf 'Categories=Graphics;\n'
        printf 'StartupNotify=true\n'
    } > "$DESKTOP_TMP"

    DESKTOP_FILE="$APPS_DIR/infinite-canvas.desktop"
    if [[ ! -f "$DESKTOP_FILE" ]] || ! cmp -s "$DESKTOP_TMP" "$DESKTOP_FILE"; then
        DESKTOP_NEW="$(mktemp "${APPS_DIR}/.infinite-canvas-desktop-new.XXXXXX")"
        install -m 644 "$DESKTOP_TMP" "$DESKTOP_NEW"
        mv -f -- "$DESKTOP_NEW" "$DESKTOP_FILE"
        DESKTOP_NEW=""
    fi
    rm -f -- "$DESKTOP_TMP"
    DESKTOP_TMP=""

    if command -v update-desktop-database >/dev/null 2>&1; then
        update-desktop-database "$APPS_DIR" >/dev/null 2>&1 || true
    fi
fi

printf '\nInfinite Canvas installed.\n'
printf '  App directory: %s\n' "$APP_DIR"
printf '  Launcher:      %s\n' "$LAUNCHER"
printf '\nStart the app:\n'
printf '  %s serve --open\n' "$LAUNCHER"
printf '  Useful options: --data-dir <directory>  --port <port>  --host <address>\n'
if [[ "$NO_DESKTOP" -eq 0 ]]; then
    printf '  Desktop launcher: %s\n' "$APPS_DIR/infinite-canvas.desktop"
else
    printf '  Desktop launcher: skipped (--no-desktop)\n'
fi
