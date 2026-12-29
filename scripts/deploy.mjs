import { execSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);

function getFlagValue(flag) {
  const idx = args.indexOf(flag);
  if (idx !== -1 && idx + 1 < args.length) return args[idx + 1];
  const prefix = `${flag}=`;
  const match = args.find((a) => a.startsWith(prefix));
  return match ? match.slice(prefix.length) : null;
}

const hasFlag = (flag) => args.includes(flag);

const modeDeploy = hasFlag('--deploy');
const modePush = hasFlag('--push');
const modeLocal = hasFlag('--local');
const modeHelp = hasFlag('--help') || hasFlag('-h');
const dryRun = hasFlag('--dry-run');
const branch = getFlagValue('--branch') || 'gh-pages';
const repoOverride = getFlagValue('--repo');
const commitMessage =
  getFlagValue('--message') || 'Update gallery images and site';

if (modeHelp) {
  console.log(`
Usage: node scripts/deploy.mjs [options]

Options:
  --deploy             Build, verify, and publish dist/ to the gh-pages branch
  --push               Build, verify, commit changes, and push to trigger GitHub Actions
  --local              Build, verify, and start local preview server (LAN accessible)
  --repo <url>         Explicit GitHub repository URL for gh-pages deployment
  --branch <name>      Target branch for --deploy (default: gh-pages)
  --message <msg>      Commit message for --push
  --dry-run            Build & verify only; print what would be deployed and the URL
  -h, --help           Show this help message
`);
  process.exit(0);
}

function run(cmd, options = {}) {
  const res = spawnSync(cmd, {
    stdio: 'inherit',
    shell: true,
    ...options,
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

function capture(cmd) {
  try {
    return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function parseGitHubRepo(remoteUrl) {
  if (!remoteUrl) return null;
  // Matches:
  //   git@github.com:Owner/Repo.git
  //   https://github.com/Owner/Repo.git
  //   ssh://git@github.com/Owner/Repo
  const match = remoteUrl.match(
    /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i,
  );
  if (!match) return null;
  const owner = match[1];
  const repo = match[2];
  const isUserSite = repo.toLowerCase() === `${owner.toLowerCase()}.github.io`;
  const pagesUrl = isUserSite
    ? `https://${owner.toLowerCase()}.github.io/`
    : `https://${owner.toLowerCase()}.github.io/${repo}/`;
  return {
    owner,
    repo,
    repoUrl: `https://github.com/${owner}/${repo}`,
    pagesUrl,
    isUserSite,
  };
}

const cwdReal = fs.realpathSync(process.cwd());
const gitRootRaw = capture('git rev-parse --show-toplevel');
const gitRootReal = gitRootRaw ? fs.realpathSync(gitRootRaw) : null;
const isStandaloneRepo = Boolean(gitRootReal && gitRootReal === cwdReal);
const isInsideParentRepo = Boolean(gitRootReal && gitRootReal !== cwdReal);

const detectedRemote = repoOverride || capture('git remote get-url origin');
const currentBranch = capture('git branch --show-current') || 'main';
const repoInfo = parseGitHubRepo(detectedRemote);

console.log('\n=== Image Gallery — Build & Host ===\n');

// Step 1: Compile
console.log('1) Compiling production build...');
run('npm run build');

// Step 2: Verify output & byte-for-byte image integrity
console.log('\n2) Verifying build output & image quality integrity...');
run('node scripts/verify-build.mjs');

// Read manifest summary
const manifest = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'dist', 'images-manifest.json'), 'utf8'),
);

console.log('\n3) Hosting URL & Status');
console.log('----------------------------------------');
console.log(`Images indexed : ${manifest.totalCount}`);
console.log(
  `Total size     : ${(manifest.totalBytes / (1024 * 1024)).toFixed(2)} MB`,
);

if (isInsideParentRepo && !repoOverride) {
  console.log('\nNOTE: This folder is currently inside a parent git repository:');
  console.log(`  Folder   : ${cwdReal}`);
  console.log(`  Git root : ${gitRootReal}`);
  console.log(`  Remote   : ${detectedRemote || '(none)'}`);
  console.log(
    '\nFor automatic GitHub Pages deploys when uploading images to images/,',
  );
  console.log('make this folder its own GitHub repository root:');
  console.log('  git init -b main');
  console.log('  git remote add origin https://github.com/<username>/<repo>.git');
  console.log('  git add . && git commit -m "Initial image gallery"');
  console.log('  git push -u origin main');
  console.log(
    '\nOr deploy dist/ directly to any existing GitHub repo with:',
  );
  console.log(
    '  ./scripts/host.sh --deploy --repo https://github.com/<username>/<repo>.git',
  );
} else if (repoInfo) {
  console.log(`Repository     : ${repoInfo.repoUrl}`);
  console.log(`GitHub Pages   : ${repoInfo.pagesUrl}`);
  console.log(`Actions URL    : ${repoInfo.repoUrl}/actions`);
  console.log(`Settings URL   : ${repoInfo.repoUrl}/settings/pages`);
} else {
  console.log('GitHub remote  : Not configured yet');
  console.log('Expected URL   : https://<username>.github.io/<repo-name>/');
}
console.log('----------------------------------------\n');

// Mode: local preview server
if (modeLocal) {
  console.log('Starting local preview server (Ctrl+C to stop)...\n');
  run('npx vite preview --host --port 4173');
  process.exit(0);
}

// Mode: commit & push to trigger GitHub Actions
if (modePush) {
  if (!isStandaloneRepo) {
    console.error(
      'Refusing to run --push because this folder is not its own git repository root.',
    );
    process.exit(1);
  }
  if (dryRun) {
    console.log(
      `[dry-run] Would stage all files, commit "${commitMessage}", and push to origin/${currentBranch}.`,
    );
    if (repoInfo) {
      console.log(`[dry-run] Site URL: ${repoInfo.pagesUrl}`);
    }
    process.exit(0);
  }
  run('git add -A');
  const status = capture('git status --porcelain');
  if (status) {
    run(`git commit -m ${JSON.stringify(commitMessage)}`);
  } else {
    console.log('No uncommitted changes to commit.');
  }
  run(`git push -u origin ${currentBranch}`);
  console.log('\nPush complete! GitHub Actions will rebuild and publish automatically.');
  if (repoInfo) {
    console.log(`Track build : ${repoInfo.repoUrl}/actions`);
    console.log(`Live URL    : ${repoInfo.pagesUrl}\n`);
  }
  process.exit(0);
}

// Mode: deploy dist/ directly to gh-pages branch
if (modeDeploy) {
  if (isInsideParentRepo && !repoOverride) {
    console.error(
      'Refusing to push gh-pages to the parent repository without explicit --repo <url>.',
    );
    process.exit(1);
  }
  if (!detectedRemote) {
    console.error(
      'No git remote found. Set origin or pass --repo https://github.com/<user>/<repo>.git',
    );
    process.exit(1);
  }
  if (dryRun) {
    console.log(
      `[dry-run] Would publish dist/ to branch "${branch}" of ${detectedRemote}.`,
    );
    if (repoInfo) {
      console.log(`[dry-run] Live URL: ${repoInfo.pagesUrl}`);
    }
    process.exit(0);
  }

  console.log(`Publishing dist/ to branch "${branch}" of ${detectedRemote}...`);
  const ghpages = require('gh-pages');
  await new Promise((resolve, reject) => {
    ghpages.publish(
      path.join(process.cwd(), 'dist'),
      {
        branch,
        repo: repoOverride || undefined,
        dotfiles: true, // ensures .nojekyll is published!
        message: commitMessage,
      },
      (err) => (err ? reject(err) : resolve()),
    );
  });

  console.log('\nDeployed successfully!');
  if (repoInfo) {
    console.log(`Live URL    : ${repoInfo.pagesUrl}`);
    console.log(
      `Reminder    : On GitHub → Settings → Pages, ensure source is set to branch "${branch}" (root /).\n`,
    );
  }
  process.exit(0);
}

// Default: check-only mode completed
console.log('Ready to host! Next commands:');
console.log('  Local preview              : ./scripts/host.sh --local   (or: npm run host:local)');
console.log('  Push (triggers GH Actions) : ./scripts/host.sh --push');
console.log('  Direct gh-pages deploy     : ./scripts/host.sh --deploy  (or: npm run deploy)');
console.log('');
