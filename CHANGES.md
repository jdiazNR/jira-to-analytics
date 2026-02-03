# Changes Made for Atlassian API Updates

## Summary
The project has been updated to work with the new Atlassian Jira API v3 and now produces the correct output format.

## API Changes Implemented

### 1. **API Endpoint Update** (src/components/query-builder.ts)
- Changed from `/rest/api/latest` to `/rest/api/3`
- Changed from `/rest/api/3/search` to `/rest/api/3/search/jql`
- Added `fields=*all&expand=changelog` to get complete field data

### 2. **Pagination Method** (src/extractor.ts, src/types.ts)
- **Old method**: Used `startAt` parameter for pagination
- **New method**: Uses `nextPageToken` for cursor-based pagination
- Added `isLast` flag to detect end of results
- Response structure now includes:
  - `nextPageToken`: Token for next page
  - `isLast`: Boolean indicating if this is the last page
  - Deprecated fields: `startAt`, `maxResult`, `total`

### 3. **Issue Counting** (src/extractor.ts)
- Added `getTotalJiraCount()` method to iterate through all pages and count total issues
- Uses `nextPageToken` to navigate through paginated results

### 4. **Debug Logging Cleanup**
- Removed excessive console.log statements that were producing 39MB+ of output
- Removed debug logs from:
  - Line 93-94: `jiraWorkItemsAccumulator` logging
  - Line 198: Individual issue conversion logging

## Output Format
The tool now produces CSV output with the following structure:

### Header
```
ID,Link,Name,Backlog,Committed,Progress,Review,Ready for Prod,Done,Type,Status,Type,Level,Resolution
```

### Example Data Row
```
NR-90207,https://new-relic.atlassian.net/browse/NR-90207,Infinite loop of StackedViews with redundant information,2023-02-17,,,,,2023-09-26,Bug,Closed,Bug,P3 - Medium,Wont Do
```

## Configuration (config.yaml)

### Workflow Stages
```yaml
Workflow:
    Backlog:
        - Backlog
        - Reopened
        - (Created)
    Committed: Selected for Development
    Progress: In Progress
    Review: In Review
    Ready for Prod: In Staging
    Done: Closed
```

### Attributes
```yaml
Attributes:
      Status: status
      Type: issuetype
      Level: priority
      Resolution: resolution
```

Note: "Type" appears twice in the output (once as the main type field, once as an attribute) which is intentional.

## How to Use

### Build
```bash
npm run build
```

### Run Extraction
```bash
node dist/cli.js -o output.csv
```

Or use the npm script:
```bash
npm run jira-extract -- -o output.csv
```

### Command Line Options
- `-i <file>` : Input config file (default: config.yaml)
- `-o <file>` : Output file (default: output.csv)
- `-u <username>` : Override username from config
- `-p <password>` : Override password/token from config
- `-l` or `--legacy` : Use legacy YAML format
- `-d` : Debug mode

## Key Files Modified
1. `src/components/query-builder.ts` - API endpoint and URL construction
2. `src/extractor.ts` - Pagination logic and issue retrieval
3. `src/types.ts` - Response type definitions
4. `config.yaml` - Configuration for New Relic Jira instance

## Testing
The extraction was tested successfully against the New Relic Atlassian instance (https://new-relic.atlassian.net) with:
- Project: NR
- Issue types: Story, Bug, GTSE
- Filter: "Relationships Experience"
- Date range: 2023-04-01 to 2024-03-31

Output file size: ~418KB with proper CSV formatting.

## Notes
- Empty date fields indicate the issue never transitioned through that workflow stage
- Priority levels (P3, P4, etc.) are data-specific and come directly from Jira
- Authentication uses Personal Access Token (Bearer token method)
