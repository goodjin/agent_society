#!/usr/bin/env node
/**
 * Agent Society Version Manager
 *
 * Usage:
 *   node scripts/version-manager.js [command] [options]
 *
 * Commands:
 *   current       Show current version
 *   list          List all available versions (from backups)
 *   compare       Compare two versions
 *   tag           Create a version tag
 *   history       Show version history
 *   validate      Validate version format
 *
 * Options:
 *   --version, -v    Specify version string
 *   --backup, -b     Specify backup directory
 *   --format, -f     Output format (json, text)
 *   --help, -h       Show help message
 */

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.dirname(__dirname);

// Colors for terminal output
const colors = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
};

///////////////////////////////////////////////////////////////////////////////
// Version Parsing and Comparison
///////////////////////////////////////////////////////////////////////////////

/**
 * Parse semantic version string
 * @param {string} versionString - Version string (e.g., "1.2.3")
 * @returns {object} Parsed version object
 */
function parseVersion(versionString) {
  const cleanVersion = versionString.replace(/^v/, '').trim();

  // Match semver format: major.minor.patch-prerelease+build
  const semverMatch = cleanVersion.match(
    /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-.]+))?(?:\+([0-9A-Za-z-.]+))?$/
  );

  if (!semverMatch) {
    return null;
  }

  return {
    major: parseInt(semverMatch[1], 10),
    minor: parseInt(semverMatch[2], 10),
    patch: parseInt(semverMatch[3], 10),
    prerelease: semverMatch[4] || null,
    build: semverMatch[5] || null,
    original: versionString,
  };
}

/**
 * Compare two version strings
 * @param {string} version1 - First version
 * @param {string} version2 - Second version
 * @returns {number} -1 if version1 < version2, 0 if equal, 1 if version1 > version2
 */
function compareVersions(version1, version2) {
  const v1 = parseVersion(version1);
  const v2 = parseVersion(version2);

  if (!v1 || !v2) {
    throw new Error(`Invalid version format: ${!v1 ? version1 : version2}`);
  }

  // Compare major version
  if (v1.major !== v2.major) {
    return v1.major > v2.major ? 1 : -1;
  }

  // Compare minor version
  if (v1.minor !== v2.minor) {
    return v1.minor > v2.minor ? 1 : -1;
  }

  // Compare patch version
  if (v1.patch !== v2.patch) {
    return v1.patch > v2.patch ? 1 : -1;
  }

  // Compare prerelease
  if (v1.prerelease && v2.prerelease) {
    return v1.prerelease.localeCompare(v2.prerelease);
  }

  if (v1.prerelease) return -1; // Prerelease is lower than release
  if (v2.prerelease) return 1;

  return 0; // Versions are equal
}

/**
 * Increment version
 * @param {string} version - Current version
 * @param {string} type - Type of increment (major, minor, patch)
 * @returns {string} New version
 */
function incrementVersion(version, type) {
  const v = parseVersion(version);

  if (!v) {
    throw new Error(`Invalid version format: ${version}`);
  }

  switch (type) {
    case 'major':
      return `${v.major + 1}.0.0`;
    case 'minor':
      return `${v.major}.${v.minor + 1}.0`;
    case 'patch':
      return `${v.major}.${v.minor}.${v.patch + 1}`;
    default:
      throw new Error(`Invalid increment type: ${type}`);
  }
}

///////////////////////////////////////////////////////////////////////////////
// Version Information
///////////////////////////////////////////////////////////////////////////////

/**
 * Get current version from package.json
 * @returns {object} Version information
 */
function getCurrentVersion() {
  const packageJsonPath = path.join(PROJECT_ROOT, 'package.json');

  if (!fs.existsSync(packageJsonPath)) {
    throw new Error('package.json not found');
  }

  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
  const version = packageJson.version || '0.0.0';

  return {
    version,
    parsed: parseVersion(version),
    path: packageJsonPath,
  };
}

/**
 * Get current git commit information
 * @returns {object} Git information
 */
function getGitInfo() {
  try {
    const commit = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
    const branch = execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf8' }).trim();
    const tag = execSync('git describe --tags --exact-match 2>/dev/null || echo ""', {
      encoding: 'utf8',
      shell: '/bin/bash',
    }).trim();

    return { commit, branch, tag };
  } catch (error) {
    return { commit: 'unknown', branch: 'unknown', tag: '' };
  }
}

/**
 * Get version from backup directory
 * @param {string} backupDir - Backup directory path
 * @returns {object|null} Version information or null if not found
 */
function getBackupVersion(backupDir) {
  const versionJsonPath = path.join(backupDir, 'version.json');

  if (!fs.existsSync(versionJsonPath)) {
    return null;
  }

  try {
    return JSON.parse(fs.readFileSync(versionJsonPath, 'utf8'));
  } catch (error) {
    return null;
  }
}

/**
 * List all available backup versions
 * @returns {Array} Array of version information objects
 */
function listBackupVersions() {
  const backupsDir = path.join(PROJECT_ROOT, 'backups');

  if (!fs.existsSync(backupsDir)) {
    return [];
  }

  const backups = fs.readdirSync(backupsDir)
    .filter(name => name.startsWith('backup_') || name.startsWith('pre_rollback_'))
    .map(name => path.join(backupsDir, name))
    .filter(dir => fs.statSync(dir).isDirectory())
    .map(dir => ({
      path: dir,
      name: path.basename(dir),
      version: getBackupVersion(dir),
    }))
    .filter(item => item.version !== null)
    .sort((a, b) => b.name.localeCompare(a.name)); // Sort by name (timestamp) descending

  return backups;
}

///////////////////////////////////////////////////////////////////////////////
// Output Formatting
///////////////////////////////////////////////////////////////////////////////

/**
 * Format version information for display
 * @param {object} versionInfo - Version information object
 * @param {string} format - Output format (text, json)
 * @returns {string} Formatted output
 */
function formatVersionInfo(versionInfo, format = 'text') {
  if (format === 'json') {
    return JSON.stringify(versionInfo, null, 2);
  }

  let output = '';
  output += `${colors.cyan}Version:${colors.reset} ${versionInfo.version || 'unknown'}\n`;

  if (versionInfo.parsed) {
    output += `${colors.cyan}Parsed:${colors.reset} major=${versionInfo.parsed.major}, ` +
      `minor=${versionInfo.parsed.minor}, patch=${versionInfo.parsed.patch}\n`;
  }

  if (versionInfo.commit) {
    output += `${colors.cyan}Commit:${colors.reset} ${versionInfo.commit}\n`;
  }

  if (versionInfo.branch) {
    output += `${colors.cyan}Branch:${colors.reset} ${versionInfo.branch}\n`;
  }

  if (versionInfo.tag) {
    output += `${colors.cyan}Tag:${colors.reset} ${versionInfo.tag}\n`;
  }

  if (versionInfo.timestamp) {
    output += `${colors.cyan}Timestamp:${colors.reset} ${versionInfo.timestamp}\n`;
  }

  if (versionInfo.backup_path) {
    output += `${colors.cyan}Backup:${colors.reset} ${versionInfo.backup_path}\n`;
  }

  return output;
}

/**
 * Format backup versions list for display
 * @param {Array} backups - Array of backup version objects
 * @param {string} format - Output format (text, json)
 * @returns {string} Formatted output
 */
function formatBackupList(backups, format = 'text') {
  if (format === 'json') {
    return JSON.stringify(backups, null, 2);
  }

  if (backups.length === 0) {
    return `${colors.yellow}No backups found${colors.reset}`;
  }

  let output = `${colors.green}Found ${backups.length} backup(s):${colors.reset}\n\n`;

  backups.forEach((backup, index) => {
    output += `${colors.blue}[${index + 1}]${colors.reset} ${backup.name}\n`;
    output += `    ${colors.cyan}Version:${colors.reset} ${backup.version.version}\n`;
    output += `    ${colors.cyan}Commit:${colors.reset} ${backup.version.commit}\n`;
    output += `    ${colors.cyan}Branch:${colors.reset} ${backup.version.branch}\n`;
    output += `    ${colors.cyan}Timestamp:${colors.reset} ${backup.version.timestamp}\n`;
    output += `    ${colors.cyan}Path:${colors.reset} ${backup.path}\n\n`;
  });

  return output;
}

///////////////////////////////////////////////////////////////////////////////
// Commands
///////////////////////////////////////////////////////////////////////////////

/**
 * Show current version
 */
function cmdCurrent(options) {
  const currentVersion = getCurrentVersion();
  const gitInfo = getGitInfo();

  const versionInfo = {
    version: currentVersion.version,
    parsed: currentVersion.parsed,
    ...gitInfo,
  };

  console.log(formatVersionInfo(versionInfo, options.format));
}

/**
 * List all available versions
 */
function cmdList(options) {
  const backups = listBackupVersions();

  if (options.format === 'json') {
    console.log(formatBackupList(backups, 'json'));
  } else {
    console.log(formatBackupList(backups, 'text'));
  }
}

/**
 * Compare two versions
 */
function cmdCompare(args, options) {
  if (args.length < 2) {
    console.error(`${colors.red}Error: compare command requires two versions${colors.reset}`);
    console.error('Usage: version-manager.js compare <version1> <version2>');
    process.exit(1);
  }

  const [version1, version2] = args;

  try {
    const result = compareVersions(version1, version2);

    let comparison;
    if (result === 0) {
      comparison = `${colors.green}equal${colors.reset}`;
    } else if (result < 0) {
      comparison = `${colors.yellow}less than${colors.reset}`;
    } else {
      comparison = `${colors.blue}greater than${colors.reset}`;
    }

    if (options.format === 'json') {
      console.log(JSON.stringify({
        version1,
        version2,
        comparison: result === 0 ? 'equal' : result < 0 ? 'less' : 'greater',
        value: result,
      }, null, 2));
    } else {
      console.log(`${colors.cyan}Comparing:${colors.reset} ${version1} vs ${version2}`);
      console.log(`${colors.cyan}Result:${colors.reset} ${version1} is ${comparison} ${version2}`);
    }
  } catch (error) {
    console.error(`${colors.red}Error:${colors.reset} ${error.message}`);
    process.exit(1);
  }
}

/**
 * Create a version tag
 */
function cmdTag(args, options) {
  const gitInfo = getGitInfo();
  const currentVersion = getCurrentVersion();

  const tag = args[0] || `v${currentVersion.version}`;

  try {
    // Create git tag
    const tagCommand = `git tag -a ${tag} -m "Version ${tag}"`;
    execSync(tagCommand, { stdio: 'inherit' });

    console.log(`${colors.green}✓${colors.reset} Created tag: ${tag}`);
    console.log(`${colors.cyan}Version:${colors.reset} ${currentVersion.version}`);
    console.log(`${colors.cyan}Commit:${colors.reset} ${gitInfo.commit}`);
  } catch (error) {
    console.error(`${colors.red}Error creating tag:${colors.reset} ${error.message}`);
    process.exit(1);
  }
}

/**
 * Show version history
 */
function cmdHistory(options) {
  try {
    // Get git tag history
    const tags = execSync('git tag -l --sort=-v:refname', { encoding: 'utf8' })
      .trim()
      .split('\n')
      .filter(tag => tag.length > 0);

    if (options.format === 'json') {
      const history = tags.map(tag => {
        const commit = execSync(`git rev-list -1 ${tag}`, { encoding: 'utf8' }).trim();
        const date = execSync(`git log -1 --format=%ci ${tag}`, { encoding: 'utf8' }).trim();
        const message = execSync(`git log -1 --format=%s ${tag}`, { encoding: 'utf8' }).trim();

        return { tag, commit, date, message };
      });

      console.log(JSON.stringify(history, null, 2));
    } else {
      console.log(`${colors.green}Version History:${colors.reset}\n`);

      tags.forEach((tag, index) => {
        const commit = execSync(`git rev-list -1 ${tag}`, { encoding: 'utf8' }).trim();
        const date = execSync(`git log -1 --format=%ci ${tag}`, { encoding: 'utf8' }).trim();
        const message = execSync(`git log -1 --format=%s ${tag}`, { encoding: 'utf8' }).trim();

        console.log(`${colors.blue}[${tags.length - index}]${colors.reset} ${tag}`);
        console.log(`    ${colors.cyan}Commit:${colors.reset} ${commit}`);
        console.log(`    ${colors.cyan}Date:${colors.reset} ${date}`);
        console.log(`    ${colors.cyan}Message:${colors.reset} ${message}\n`);
      });
    }
  } catch (error) {
    console.error(`${colors.red}Error getting history:${colors.reset} ${error.message}`);
    process.exit(1);
  }
}

/**
 * Validate version format
 */
function cmdValidate(args, options) {
  if (args.length === 0) {
    console.error(`${colors.red}Error: validate command requires a version string${colors.reset}`);
    console.error('Usage: version-manager.js validate <version>');
    process.exit(1);
  }

  const version = args[0];
  const parsed = parseVersion(version);

  if (options.format === 'json') {
    console.log(JSON.stringify({
      version,
      valid: parsed !== null,
      parsed: parsed || null,
    }, null, 2));
  } else {
    if (parsed) {
      console.log(`${colors.green}✓${colors.reset} Valid semantic version: ${version}`);
      console.log(`${colors.cyan}Major:${colors.reset} ${parsed.major}`);
      console.log(`${colors.cyan}Minor:${colors.reset} ${parsed.minor}`);
      console.log(`${colors.cyan}Patch:${colors.reset} ${parsed.patch}`);
      if (parsed.prerelease) {
        console.log(`${colors.cyan}Prerelease:${colors.reset} ${parsed.prerelease}`);
      }
      if (parsed.build) {
        console.log(`${colors.cyan}Build:${colors.reset} ${parsed.build}`);
      }
    } else {
      console.log(`${colors.red}✗${colors.reset} Invalid semantic version: ${version}`);
      process.exit(1);
    }
  }
}

///////////////////////////////////////////////////////////////////////////////
// Help
///////////////////////////////////////////////////////////////////////////////

function showHelp() {
  console.log(`
${colors.cyan}Agent Society Version Manager${colors.reset}

${colors.yellow}Usage:${colors.reset}
  node scripts/version-manager.js [command] [options]

${colors.yellow}Commands:${colors.reset}
  ${colors.green}current${colors.reset}       Show current version
  ${colors.green}list${colors.reset}          List all available versions (from backups)
  ${colors.green}compare${colors.reset}       Compare two versions
  ${colors.green}tag${colors.reset}           Create a version tag
  ${colors.green}history${colors.reset}       Show version history
  ${colors.green}validate${colors.reset}      Validate version format

${colors.yellow}Options:${colors.reset}
  ${colors.green}--version, -v${colors.reset}    Specify version string
  ${colors.green}--backup, -b${colors.reset}     Specify backup directory
  ${colors.green}--format, -f${colors.reset}     Output format (json, text)
  ${colors.green}--help, -h${colors.reset}       Show help message

${colors.yellow}Examples:${colors.reset}
  node scripts/version-manager.js current
  node scripts/version-manager.js list --format json
  node scripts/version-manager.js compare 1.2.3 1.2.4
  node scripts/version-manager.js tag v1.2.3
  node scripts/version-manager.js validate 1.2.3-beta
`);
}

///////////////////////////////////////////////////////////////////////////////
// Main
///////////////////////////////////////////////////////////////////////////////

function main() {
  const args = process.argv.slice(2);
  const command = args[0] || 'help';
  const commandArgs = args.slice(1);

  const options = {
    format: 'text',
  };

  // Parse options
  for (let i = 0; i < commandArgs.length; i++) {
    if (commandArgs[i] === '--format' || commandArgs[i] === '-f') {
      options.format = commandArgs[++i];
    } else if (commandArgs[i] === '--help' || commandArgs[i] === '-h') {
      showHelp();
      process.exit(0);
    }
  }

  // Filter out options to get positional args
  const positionalArgs = commandArgs.filter(arg => !arg.startsWith('--') && !arg.startsWith('-'));

  try {
    switch (command) {
      case 'current':
        cmdCurrent(options);
        break;
      case 'list':
        cmdList(options);
        break;
      case 'compare':
        cmdCompare(positionalArgs, options);
        break;
      case 'tag':
        cmdTag(positionalArgs, options);
        break;
      case 'history':
        cmdHistory(options);
        break;
      case 'validate':
        cmdValidate(positionalArgs, options);
        break;
      case 'help':
      default:
        showHelp();
        break;
    }
  } catch (error) {
    console.error(`${colors.red}Error:${colors.reset} ${error.message}`);
    process.exit(1);
  }
}

main();
