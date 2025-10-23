import { getStagingDates } from './components/staging-parser';
import { getAttributes, parseAttributeArray } from './components/attribute-parser';
import { JiraWorkItem } from './components/jira-work-item';
import { getJson, postJson } from './components/jira-adapter';
import {
  buildJiraSearchQueryUrl,
  buildFirstJiraSearchQueryUrl,
  buildJiraGetProjectsUrl,
  buildJQL,
  buildJiraApproximateCountUrl,
} from './components/query-builder';
import {
  JiraExtractorConfig,
  JiraApiIssue,
  JiraApiIssueQueryResponse,
  JiraApiApproximateCountResponse,
  Auth,
} from './types';

class JiraExtractor {
  config: JiraExtractorConfig;

  constructor(config: JiraExtractorConfig) {
    this.config = config;
    this.config.batchSize = 25; // todo: make configurable
  }

  async testConnection(): Promise<boolean> {
    const url = buildJiraGetProjectsUrl(this.config.connection.url);
    try {
      await getJson(url, this.config.connection.auth);
    } catch (err) {
      return false;
    }
    return true;
  }

  // Validates configuration before running extraction procedure(s)
  // If this function passes, it should imply a valid configuration setup
  async validate(): Promise<boolean> {
    const apiRootUrl = this.config.connection.url;
    
    if (!apiRootUrl) {
      throw new Error('URL for extraction not set.');
    }
    const isValidAuth = await this.testConnection();
    if (!isValidAuth) {
      throw new Error('Could not authenticate provided credentials.');
    }
    const jql = this.getJQL();
    const queryUrl: string = this.getJiraFirstIssuesQueryUrl(jql);

    const testResponse: JiraApiIssueQueryResponse = await getJson(queryUrl, this.config.connection.auth);
    if (testResponse.errorMessages) {
      throw new Error(testResponse.errorMessages.join('\n'));
    }

    if (testResponse.total === 0) {
      throw new Error(`No JIRA Issues found with the generated JQL:\n${jql}\nPlease modify your configuration.`);
    }

    if (!testResponse.nextPageToken) {
      throw new Error(`Error calling JIRA API at the following url:\n${queryUrl}\n using JQL: ${jql}`);
    }
    return true;
  }

  async extractAll(statusHook = ((n: number) => null), debug: boolean = false): Promise<JiraWorkItem[]> {
    await this.validate();

    const batchSize: number = this.config.batchSize || 25;
    const jql: string = this.getJQL();

    if (debug) {
      console.log(`Using the following JQL for extracting:\n${jql}\n`);
    }

    const totalJiraCount: number = await this.getTotalJiraCount(jql);

    if (totalJiraCount === 0) {
      throw new Error(`No stories found under search conditions using the following JQL:
        ${jql}
        Please check your configuration.`);
    }
    
    const actualBatchSize: number = batchSize === 0 ? totalJiraCount : batchSize;
    let jiraWorkItemsAccumulator: JiraWorkItem[] = [];

    // Get first batch
    let currentResponse: JiraApiIssueQueryResponse = await this.getIssuesFirstFromJiraWithMetadata(jql, actualBatchSize);
    jiraWorkItemsAccumulator.push(...currentResponse.issues.map(this.convertIssueToWorkItem));
    
    let processedCount = currentResponse.issues.length;
    statusHook(Math.floor((processedCount / totalJiraCount) * 100));

    // Get remaining batches
    while (!currentResponse.isLast) {
      currentResponse = await this.getIssuesFromJiraWithMetadata(jql, currentResponse.nextPageToken, actualBatchSize);
      jiraWorkItemsAccumulator.push(...currentResponse.issues.map(this.convertIssueToWorkItem));
      processedCount += currentResponse.issues.length;
      statusHook(Math.floor((processedCount / totalJiraCount) * 100));
    }
    statusHook(100);

    // Apply privacy filters if configured
    if (this.config.featureFlags && this.config.featureFlags['MaskName']) {
      jiraWorkItemsAccumulator.forEach(workItem => workItem.name = '');
    }
    
    return jiraWorkItemsAccumulator;
  }

  toCSV(workItems: JiraWorkItem[], withHeader: boolean = true): string {
    const attributes = this.config.attributes || {};
    const stages = Object.keys(this.config.workflow);
    const attributeKeys = Object.keys(attributes);
    
    const header = `ID,Link,Name,${stages.join(',')},Type,${attributeKeys.join(',')}${this.config.teams ? ',Team' : ''}`;
    const rows = withHeader ? [header] : [];
    
    for (const item of workItems) {
      rows.push(item.toCSV(this.config));
    }
    
    return rows.join('\n') + '\n';
  };

  private async getTotalJiraCount(jql: string): Promise<number> {
    const approximateCountUrl: string = buildJiraApproximateCountUrl(this.config.connection.url);
    const requestBody = { jql };
    
    try {
      const response: JiraApiApproximateCountResponse = await postJson(approximateCountUrl, this.config.connection.auth, requestBody);
      return response.count;
    } catch (error) {
      // Fallback to the old method if the new API is not available or fails
      console.warn('Approximate count API failed, falling back to pagination method:', error.message);
      return this.getTotalJiraCountFallback(jql);
    }
  }

  private async getTotalJiraCountFallback(jql: string): Promise<number> {
    let metadataQueryUrl: string = this.getJiraFirstIssuesQueryUrl(jql, 50);
    let metadata: JiraApiIssueQueryResponse = await getJson(metadataQueryUrl, this.config.connection.auth);
    let nextPageToken: string = metadata.nextPageToken;
    let totalIssues: number = metadata.issues.length;

    while (!metadata.isLast) {
      metadataQueryUrl = this.getJiraIssuesQueryUrl(jql, nextPageToken, 50);
      metadata = await getJson(metadataQueryUrl, this.config.connection.auth);
      totalIssues += metadata.issues.length;
      nextPageToken = metadata.nextPageToken;
    }
    
    return totalIssues;
  }  
  
  private async getIssuesFirstFromJiraWithMetadata(jql: string, batchSize: number): Promise<JiraApiIssueQueryResponse> {
    const queryUrl = this.getJiraFirstIssuesQueryUrl(jql, batchSize);
    const json: JiraApiIssueQueryResponse = await getJson(queryUrl, this.config.connection.auth);
    if (!json.issues) {
      throw new Error('Could not retrieve issues from object');
    }
    return json;
  }

  private async getIssuesFromJiraWithMetadata(jql: string, nextPageToken: string, batchSize: number): Promise<JiraApiIssueQueryResponse> {
    const queryUrl = this.getJiraIssuesQueryUrl(jql, nextPageToken, batchSize);
    const json: JiraApiIssueQueryResponse = await getJson(queryUrl, this.config.connection.auth);
    if (!json.issues) {
      throw new Error('Could not retrieve issues from object');
    }
    return json;
  }

  private getJiraFirstIssuesQueryUrl(jql: string, batchSize: number = 1): string {
    const apiRootUrl = this.config.connection.url;
    const queryUrl: string = buildFirstJiraSearchQueryUrl(
      {
        apiRootUrl,
        jql,
        batchSize: batchSize,
      });
    return queryUrl;
  }

  private getJiraIssuesQueryUrl(jql: string, nextPageToken: string = null, batchSize: number = 1): string {
    const apiRootUrl = this.config.connection.url;
    const queryUrl: string = buildJiraSearchQueryUrl(
      {
        apiRootUrl,
        jql,
        nextPageToken: nextPageToken,
        batchSize: batchSize,
      });
    return queryUrl;
  }

  private getJQL(): string {
    const { projects, issueTypes, filters, startDate, endDate, customJql } = this.config;
    const jql: string = buildJQL(
      {
        projects,
        issueTypes,
        filters,
        startDate,
        endDate,
        customJql,
      },
    );
    return jql;
  }

  private convertIssueToWorkItem = (issue: JiraApiIssue): JiraWorkItem => {
    const workflow = this.config.workflow;
    const attributes = this.config.attributes;
    const teams = this.config.teams;
    const key: string = issue.key;
    const name: string = issue.fields['summary'];
    const stagingDates: string[] = getStagingDates(issue, workflow);
    const type: string = issue.fields.issuetype.name ? issue.fields.issuetype.name : '';

    let attributesKeyVal = {};
    if (attributes) {
      const requestedAttributeSystemNames: string[] = Object.keys(attributes).map(key => attributes[key]);
      attributesKeyVal = getAttributes(issue.fields, requestedAttributeSystemNames);
    }

    // If project is configured for team, add team attribute
    if (teams) {
      const issueProjectkey = issue.fields.project.key;

      const inTeams = Object.keys(teams).filter(team => {
        const teamProjects = teams[team];
        return teamProjects.some(project => {
          return project == issueProjectkey;
        });
      });

      attributesKeyVal['team'] = parseAttributeArray(inTeams);

    }

    return new JiraWorkItem(key, stagingDates, name, type, attributesKeyVal);
  };
};

export {
  JiraExtractor,
};
