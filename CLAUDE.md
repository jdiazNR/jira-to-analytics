# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is a TypeScript-based ETL tool that extracts workflow data from Jira using the REST API v3 and transforms it into CSV/JSON format compatible with ActionableAgile™ Analytics. The tool reads YAML configuration, queries Jira issues with JQL, parses changelog history to extract workflow stage dates, and outputs structured data files.

**Key Purpose**: Convert Jira issue data into ActionableAgile Analytics-compatible format with workflow stage transition dates.

## Building and Running

### Development Workflow
```bash
# Build TypeScript to JavaScript (required before running)
npm run build

# Run extraction with default config.yaml
node dist/cli.js

# Run with custom config and output
node dist/cli.js -i myconfig.yaml -o output.csv

# Watch mode for development
npm run tsc:w
```

### Testing
```bash
# Run all tests
npm test

# Watch mode
npm run test:watch

# Linting
npm run lint
```

### Command Line Options
- `-i <file>` : Input config file (default: config.yaml)
- `-o <file>` : Output file (.csv or .json, default: output.csv)
- `-u <username>` : Override username from config
- `-p <password>` : Override password/token from config
- `-l` or `--legacy` : Use legacy YAML format
- `-d` : Debug mode (shows JQL query)

## Architecture

### Data Flow Pipeline
```
config.yaml → YAML Converter → JQL Builder → Jira API v3 (paginated) → Issue Converter → CSV/JSON Output
```

### Core Components

**Entry Point: `cli.ts`**
- CLI argument parsing with yargs
- Orchestrates: load config → validate connection → extract data → write output

**Extractor (`src/extractor.ts`)**
- Main class: `JiraExtractor`
- `extractAll()`: Orchestrates full extraction with cursor-based pagination
- `convertIssueToWorkItem()`: Transforms Jira API issue to internal model
- `getTotalJiraCount()`: Uses `/search/approximate-count` endpoint (POST)
- **Critical**: Uses cursor pagination (`nextPageToken`, `isLast`), NOT offset-based

**Query Builder (`src/components/query-builder.ts`)**
- Constructs JQL queries from config criteria (projects, types, filters, dates)
- Builds API v3 URLs:
  - First page: `/rest/api/3/search/jql?jql=...&maxResults=X&fields=*all&expand=names,changelog`
  - Next pages: adds `&nextPageToken=TOKEN`
  - Count endpoint: `/rest/api/3/search/approximate-count` (POST)

**Staging Parser (`src/components/staging-parser.ts`)**
- `getStagingDates()`: Core logic to extract workflow stage dates from issue changelog
- Maps Jira status transitions to configured workflow stages
- Handles special markers: `(Created)` and `(Resolved)`
- Returns array of dates in YYYY-MM-DD format (one per workflow stage)
- **Critical**: Filters dates chronologically to prevent backward time jumps

**Jira Adapter (`src/components/jira-adapter.ts`)**
- `getJson()`: GET requests with authentication
- `postJson()`: POST requests (needed for API v3 count endpoint)
- Authentication support: OAuth, Personal Token (Bearer), Basic Auth, Self-signed certs

**Attribute Parser (`src/components/attribute-parser.ts`)**
- Extracts custom fields and standard fields from Jira issues
- Handles nested objects (dot notation), arrays (joins with `;`), complex types

**Work Item Model (`src/components/jira-work-item.ts`)**
- `JiraWorkItem` class represents transformed issue
- `toCSV()`: Serializes to CSV row format
- Properties: id, stageDates[], name, type, attributes{}

**YAML Converter (`src/components/yaml-converter.ts`)**
- Parses YAML config into `JiraExtractorConfig` TypeScript object
- Supports both new and legacy config formats

**Types (`src/types.ts`)**
- `JiraApiIssueQueryResponse`: Response with `nextPageToken`, `isLast`, `issues[]`
- `JiraExtractorConfig`: Complete configuration structure
- `Workflow`: Map of stage names to Jira status arrays
- `Auth`: Union type for OAuth/Personal Token/Basic Auth

## Jira API v3 Migration (Critical Context)

**This codebase was recently migrated from Jira API v2 to v3.** Key changes:

### Pagination Model Changed
- **Old**: Offset-based with `startAt` parameter (`/rest/api/latest/search`)
- **New**: Cursor-based with `nextPageToken` and `isLast` flag (`/rest/api/3/search/jql`)
- **Impact**: Loop structure changed from `for` with batches to `while (!isLast)`

### Count Retrieval Changed
- **Old**: `response.total` field from search response
- **New**: Dedicated POST endpoint `/rest/api/3/search/approximate-count`
- **Impact**: New method `getTotalJiraCount()` added

### Response Structure Changed
```typescript
// API v3 response (current)
{
  issues: JiraApiIssue[],
  nextPageToken?: string,  // undefined on last page
  isLast: boolean,
  // Deprecated but still present:
  startAt, maxResult, total  // No longer reliable
}
```

### URL Changes
- Base: `/rest/api/latest` → `/rest/api/3`
- Search: `/search` → `/search/jql`
- Added parameters: `fields=*all`, `expand=names,changelog`

## Configuration Structure (config.yaml)

### Connection Section
```yaml
Connection:
    Domain: https://instance.atlassian.net
    Username: user@example.com
    Password: <personal-access-token>
    # OR OAuth:
    # Consumer Key: key
    # Private Key: |
    #   -----BEGIN RSA PRIVATE KEY-----
    #   ...
    # Token: token
    # Token Secret: secret
```

### Criteria Section (Optional)
```yaml
Criteria:
    Project:
        - PROJ1
        - PROJ2
    Issue types:
        - Story
        - Bug
    Filters:
        - "Filter Name"
    Start Date: 2023-01-01  # Excludes resolved before this date
    End Date: 2024-12-31    # Includes resolved before this date
```

### Workflow Section (Required, minimum 2 stages)
```yaml
Workflow:
    Backlog:
        - Backlog
        - Reopened
        - (Created)  # Special marker: use issue creation date
    In Progress: In Progress
    Done:
        - Closed
        - (Resolved)  # Special marker: use resolution date
```

**Critical**: Stages must be in workflow order. All issue types must follow same workflow.

### Attributes Section (Optional)
```yaml
Attributes:
    Status: status           # Standard field
    Type: issuetype
    Priority: priority
    Resolution: resolution
    Team: customfield_10000  # Custom field
    Labels: labels
```

### Teams Section (Optional)
```yaml
Teams:
    TeamA:
        - PROJ1
        - PROJ2
    TeamB:
        - PROJ3
```

### Feature Flags (Optional)
```yaml
Feature Flags:
    MaskName: true   # Hides issue names for privacy
    MaskLink: true   # Hides issue links
```

## Output Format

**CSV Structure**:
```
ID,Link,Name,[Workflow Stages...],Type,[Attributes...],Team?
```

**Example**:
```csv
ID,Link,Name,Backlog,In Progress,Done,Type,Status,Priority
PROJ-123,https://domain/browse/PROJ-123,Issue name,2023-01-15,2023-01-20,2023-01-25,Story,Closed,High
```

**Date Format**: YYYY-MM-DD (empty if issue never entered that stage)

## Common Patterns

### Adding Support for New Jira Field Type
1. Update `attribute-parser.ts` → `getAttributes()` to handle the field structure
2. Add field name to supported standard fields list if it's a Jira standard field
3. Test with config: `Attributes: { MyField: newfieldname }`

### Changing Pagination Behavior
- Modify `src/extractor.ts` → `extractAll()`
- **Never** revert to offset-based pagination (API v3 doesn't support it reliably)
- Batch size controlled by `config.batchSize` (default: 25)

### Debugging Extraction Issues
1. Enable debug mode: `node dist/cli.js -d` (shows JQL query)
2. Check Jira API response structure in `jira-adapter.ts`
3. Verify workflow stage mapping in `staging-parser.ts`
4. Validate config with `JiraExtractor.validate()`

### Working with Changelog Parsing
- Changelog format: `issue.changelog.histories[]` → each has `items[]` with field changes
- Look for `items[]` where `field === "status"` to find status transitions
- `fromString` and `toString` contain old and new status values
- `created` field has transition timestamp (ISO 8601)

## Critical Constraints

1. **API v3 Only**: Do not add code that uses `/rest/api/latest` or offset pagination
2. **Workflow Order**: Stages in config.yaml MUST be in sequential workflow order
3. **Date Chronology**: `staging-parser.ts` filters dates to prevent backward time travel
4. **Authentication**: Support OAuth, Personal Token, and Basic Auth (do not remove any)
5. **Batch Size**: Default 25, configurable, but must stay under Jira's `maxResults` limit
6. **CSV Format**: Must match ActionableAgile Analytics spec (see README or actionableagile.com)

## Known Issues/Limitations

- No support for multiple workflows per issue type within same extraction
- Custom fields with complex nested objects may need manual parsing updates
- Jira Cloud only (Jira Server/DC may have different API endpoints)
- CSV output escapes quotes, apostrophes, commas, backslashes in string fields

## Testing Strategy

- Unit tests use Mocha + Chai
- Test files: `*.spec.ts` co-located with source files
- Mock Jira API responses with `nock` library
- Key test areas: query builder, attribute parser, staging date extraction
