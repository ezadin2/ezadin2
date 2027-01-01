// Reads your public GitHub data and saves it to profile/data/github.json.
// Needs GITHUB_TOKEN. Without it, prints a message and exits cleanly
// (the cards then show sample data).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(await fs.readFile(path.join(here, 'config.json'), 'utf8'));
const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.log('No GITHUB_TOKEN found. Skipping fetch, the cards will show sample data.');
  process.exit(0);
}

const to = new Date();
const from = new Date(to.getTime() - 364 * 24 * 3600 * 1000);

const query = `
query($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) {
    name
    followers { totalCount }
    contributionsCollection(from: $from, to: $to) {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount contributionLevel } }
      }
    }
    repositories(ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false, first: 100, orderBy: { field: PUSHED_AT, direction: DESC }) {
      totalCount
      nodes {
        stargazerCount
        languages(first: 8, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name } }
        }
      }
    }
  }
}`;

const res = await fetch('https://api.github.com/graphql', {
  method: 'POST',
  headers: {
    Authorization: `bearer ${token}`,
    'Content-Type': 'application/json',
    'User-Agent': 'profile-cards'
  },
  body: JSON.stringify({
    query,
    variables: { login: config.username, from: from.toISOString(), to: to.toISOString() }
  })
});

const json = await res.json();
if (!res.ok || json.errors || !json.data?.user) {
  console.error('GitHub API error:', JSON.stringify(json.errors || json, null, 2));
  process.exit(0); // keep the last good cards instead of failing the workflow
}

const u = json.data.user;
const cc = u.contributionsCollection;

const langMap = new Map();
let stars = 0;
for (const r of u.repositories.nodes) {
  stars += r.stargazerCount;
  for (const e of r.languages.edges) {
    langMap.set(e.node.name, (langMap.get(e.node.name) || 0) + e.size);
  }
}
const languages = [...langMap].map(([name, size]) => ({ name, size })).sort((a, b) => b.size - a.size);

const levelMap = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
const days = cc.contributionCalendar.weeks
  .flatMap((w) => w.contributionDays)
  .map((d) => ({ date: d.date, count: d.contributionCount, level: levelMap[d.contributionLevel] ?? 0 }));

const out = {
  login: config.username,
  name: u.name,
  followers: u.followers.totalCount,
  stats: {
    commits: cc.totalCommitContributions,
    prs: cc.totalPullRequestContributions,
    issues: cc.totalIssueContributions,
    stars,
    repos: u.repositories.totalCount
  },
  total: cc.contributionCalendar.totalContributions,
  languages,
  days
};

await fs.mkdir(path.join(here, 'data'), { recursive: true });
await fs.writeFile(path.join(here, 'data', 'github.json'), JSON.stringify(out));
console.log(`Saved data for ${config.username}: ${out.total} contributions, ${days.length} days.`);
