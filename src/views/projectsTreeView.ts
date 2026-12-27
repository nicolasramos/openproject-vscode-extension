import * as vscode from 'vscode';
import { WorkPackage, Project, PagedResult } from '../api/types';
import { OpenProjectClient, DEFAULT_PAGE_SIZE } from '../api/client';
import {
    WorkPackageListPreferences,
    buildWorkPackageFilters
} from './listPreferences';

/**
 * Tree item types
 */
export type TreeItemType = 'project' | 'workPackage' | 'loading' | 'error' | 'loadMore';

/** Argument passed by a Load more tree item. */
export type LoadMoreScope =
    | { kind: 'projects' }
    | { kind: 'projectWorkPackages'; projectId: number }
    | { kind: 'myTasks' };

interface LoadedPage<T> {
    items: T[];
    total: number;
    page: number;
    pageSize: number;
    hasMore: boolean;
}

/**
 * Append a fetched page. `offset` on the result is the 1-based page number.
 * A short or empty page ends the list even if the server still reports a remainder.
 */
function toLoadedPage<T>(previous: LoadedPage<T> | undefined, result: PagedResult<T>): LoadedPage<T> {
    const continuing = !!previous && result.offset === previous.page + 1;
    const items = continuing ? previous.items.concat(result.elements) : result.elements;
    const hasMore = result.elements.length > 0 && items.length < result.total && result.hasMore;

    return {
        items,
        total: result.total,
        page: result.offset,
        pageSize: result.pageSize,
        hasMore
    };
}

/**
 * Custom tree item for OpenProject entities
 */
export class OpenProjectTreeItem extends vscode.TreeItem {
    constructor(
        public readonly label: string,
        public readonly itemType: TreeItemType,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState,
        public readonly data?: Project | WorkPackage,
        public readonly command?: vscode.Command
    ) {
        super(label, collapsibleState);

        this.contextValue = itemType;
        this.tooltip = this.getTooltip();
        this.iconPath = this.getIcon();
        this.description = this.getDescription();
    }

    private getTooltip(): string {
        if (this.itemType === 'project' && this.data) {
            const project = this.data as Project;
            return vscode.l10n.t('Project: {0}\nIdentifier: {1}', project.name, project.identifier);
        }

        if (this.itemType === 'workPackage' && this.data) {
            const wp = this.data as WorkPackage;
            const status = wp._embedded?.status?.name || vscode.l10n.t('Unknown');
            const type = wp._embedded?.type?.name || vscode.l10n.t('Task');
            return vscode.l10n.t('{0} #{1}\nStatus: {2}\n\n{3}', type, wp.id, status, wp.subject);
        }

        return this.label;
    }

    private getIcon(): vscode.ThemeIcon {
        switch (this.itemType) {
            case 'project':
                return new vscode.ThemeIcon('project');
            case 'workPackage': {
                const wp = this.data as WorkPackage;
                const isClosed = wp._embedded?.status?.isClosed;
                return isClosed
                    ? new vscode.ThemeIcon('check', new vscode.ThemeColor('testing.iconPassed'))
                    : new vscode.ThemeIcon('circle-outline', new vscode.ThemeColor('testing.iconQueued'));
            }
            case 'loading':
                return new vscode.ThemeIcon('loading~spin');
            case 'loadMore':
                return new vscode.ThemeIcon('ellipsis');
            case 'error':
                return new vscode.ThemeIcon('error');
            default:
                return new vscode.ThemeIcon('circle-outline');
        }
    }

    private getDescription(): string | undefined {
        if (this.itemType === 'workPackage' && this.data) {
            const wp = this.data as WorkPackage;
            return `#${wp.id} - ${wp._embedded?.status?.name || ''}`;
        }
        return undefined;
    }
}

/**
 * Tree Data Provider for Projects view
 */
export class ProjectsTreeDataProvider implements vscode.TreeDataProvider<OpenProjectTreeItem> {
    private _onDidChangeTreeData: vscode.EventEmitter<OpenProjectTreeItem | undefined | null> =
        new vscode.EventEmitter<OpenProjectTreeItem | undefined | null>();
    readonly onDidChangeTreeData: vscode.Event<OpenProjectTreeItem | undefined | null> =
        this._onDidChangeTreeData.event;

    private readonly _onDidChangeDescription = new vscode.EventEmitter<string>();
    readonly onDidChangeDescription: vscode.Event<string> = this._onDidChangeDescription.event;

    private projectPage: LoadedPage<Project> | undefined;
    private projectRequest: Promise<LoadedPage<Project> | undefined> | undefined;
    private workPackagesByProject: Map<number, LoadedPage<WorkPackage>> = new Map();
    private workPackageRequests: Map<number, Promise<LoadedPage<WorkPackage> | undefined>> = new Map();
    private loadingMoreProjects = false;
    private generation = 0;

    constructor(
        private client: OpenProjectClient | null,
        private readonly preferences: WorkPackageListPreferences
    ) {
        this.preferences.onDidChange(() => this.refresh());
    }

    /**
     * Update the API client
     */
    setClient(client: OpenProjectClient | null): void {
        this.client = client;
        this.refresh();
    }

    /**
     * Refresh the tree view. Drops loaded pages so the next read starts at page 1.
     */
    refresh(): void {
        this.generation++;
        this.projectPage = undefined;
        this.projectRequest = undefined;
        this.workPackagesByProject.clear();
        this.workPackageRequests.clear();
        this.loadingMoreProjects = false;
        this.publishDescription();
        this._onDidChangeTreeData.fire(undefined);
    }

    getViewDescription(): string {
        if (!this.projectPage) {
            return this.preferences.describeProjects();
        }
        return this.preferences.describeProjects(this.projectPage.items.length, this.projectPage.total);
    }

    /**
     * Get tree item
     */
    getTreeItem(element: OpenProjectTreeItem): vscode.TreeItem {
        return element;
    }

    /**
     * Fetch the next page for the projects list or for one project's work packages.
     * Does not walk pages on its own; one call loads one page.
     */
    async loadMore(scope: LoadMoreScope): Promise<void> {
        if (!this.client) {
            return;
        }
        if (scope.kind === 'projects') {
            await this.loadMoreProjects();
            return;
        }
        if (scope.kind === 'projectWorkPackages') {
            await this.loadMoreProjectWorkPackages(scope.projectId);
        }
    }

    /**
     * Get children of a tree item
     */
    async getChildren(element?: OpenProjectTreeItem): Promise<OpenProjectTreeItem[]> {
        if (!this.client) {
            return [
                new OpenProjectTreeItem(
                    vscode.l10n.t('Not configured. Click to configure.'),
                    'error',
                    vscode.TreeItemCollapsibleState.None,
                    undefined,
                    {
                        command: 'openproject.authenticate',
                        title: vscode.l10n.t('Configure OpenProject')
                    }
                )
            ];
        }

        try {
            if (!element) {
                const page = await this.ensureProjects();
                if (!page || page.items.length === 0) {
                    return [
                        new OpenProjectTreeItem(
                            vscode.l10n.t('No projects found'),
                            'error',
                            vscode.TreeItemCollapsibleState.None
                        )
                    ];
                }

                const items = page.items.map(project => this.createProjectItem(project));
                if (page.hasMore) {
                    items.push(this.createLoadMoreItem(
                        vscode.l10n.t('Load more ({0} of {1})', page.items.length, page.total),
                        { kind: 'projects' },
                        'load-more-projects'
                    ));
                }
                return items;
            }

            if (element.itemType !== 'project' || !element.data) {
                return [];
            }

            const project = element.data as Project;
            const page = await this.ensureProjectWorkPackages(project.id);
            if (!page) {
                return [];
            }
            element.description = vscode.l10n.t('{0} of {1}', page.items.length, page.total);

            if (page.items.length === 0) {
                return [
                    new OpenProjectTreeItem(
                        this.preferences.isAssignedToMe()
                            ? vscode.l10n.t('No tasks assigned to you')
                            : vscode.l10n.t('No work packages'),
                        'error',
                        vscode.TreeItemCollapsibleState.None
                    )
                ];
            }

            const items = page.items.map(wp => this.createWorkPackageItem(wp));
            if (page.hasMore) {
                items.push(this.createLoadMoreItem(
                    vscode.l10n.t('Load more ({0} of {1})', page.items.length, page.total),
                    { kind: 'projectWorkPackages', projectId: project.id },
                    `load-more-project-${project.id}`
                ));
            }
            return items;
        } catch (error) {
            console.error('Error loading tree data:', error);
            return [
                new OpenProjectTreeItem(
                    vscode.l10n.t('Error: {0}', error instanceof Error ? error.message : 'Unknown error'),
                    'error',
                    vscode.TreeItemCollapsibleState.None
                )
            ];
        }
    }

    private createProjectItem(project: Project): OpenProjectTreeItem {
        const item = new OpenProjectTreeItem(
            project.name,
            'project',
            vscode.TreeItemCollapsibleState.Collapsed,
            project
        );
        item.id = `project-${project.id}`;
        const page = this.workPackagesByProject.get(project.id);
        if (page) {
            item.description = vscode.l10n.t('{0} of {1}', page.items.length, page.total);
        }
        return item;
    }

    private createWorkPackageItem(wp: WorkPackage): OpenProjectTreeItem {
        const item = new OpenProjectTreeItem(
            wp.subject,
            'workPackage',
            vscode.TreeItemCollapsibleState.None,
            wp,
            {
                command: 'openproject.viewActivities',
                title: vscode.l10n.t('View Activities'),
                arguments: [wp]
            }
        );
        item.id = `wp-${wp.id}`;
        return item;
    }

    private createLoadMoreItem(label: string, scope: LoadMoreScope, id: string): OpenProjectTreeItem {
        const item = new OpenProjectTreeItem(
            label,
            'loadMore',
            vscode.TreeItemCollapsibleState.None,
            undefined,
            {
                command: 'openproject.loadMore',
                title: vscode.l10n.t('Load more'),
                arguments: [scope]
            }
        );
        item.id = id;
        return item;
    }

    private publishDescription(): void {
        this._onDidChangeDescription.fire(this.getViewDescription());
    }

    private ensureProjects(): Promise<LoadedPage<Project> | undefined> {
        if (this.projectPage) {
            return Promise.resolve(this.projectPage);
        }
        if (!this.projectRequest) {
            const request = this.fetchProjects(1, undefined);
            this.projectRequest = request;
            void request.finally(() => {
                if (this.projectRequest === request) {
                    this.projectRequest = undefined;
                }
            });
        }
        return this.projectRequest;
    }

    private async fetchProjects(
        offset: number,
        previous: LoadedPage<Project> | undefined
    ): Promise<LoadedPage<Project> | undefined> {
        if (!this.client) {
            return undefined;
        }
        const generation = this.generation;
        const result = await this.client.getProjects({
            pageSize: previous?.pageSize ?? DEFAULT_PAGE_SIZE,
            offset
        });
        if (generation !== this.generation) {
            return this.projectPage;
        }
        this.projectPage = toLoadedPage(previous, result);
        this.publishDescription();
        return this.projectPage;
    }

    private async loadMoreProjects(): Promise<void> {
        const existing = this.projectPage;
        if (!existing?.hasMore || this.projectRequest || this.loadingMoreProjects) {
            return;
        }
        this.loadingMoreProjects = true;
        try {
            const page = await this.fetchProjects(existing.page + 1, existing);
            if (page) {
                this._onDidChangeTreeData.fire(undefined);
            }
        } catch (error) {
            console.error('Error loading more projects:', error);
            vscode.window.showErrorMessage(
                vscode.l10n.t('Error: {0}', error instanceof Error ? error.message : 'Unknown error')
            );
        } finally {
            this.loadingMoreProjects = false;
        }
    }

    private ensureProjectWorkPackages(projectId: number): Promise<LoadedPage<WorkPackage> | undefined> {
        const cached = this.workPackagesByProject.get(projectId);
        if (cached) {
            return Promise.resolve(cached);
        }
        const inflight = this.workPackageRequests.get(projectId);
        if (inflight) {
            return inflight;
        }
        const request = this.fetchProjectWorkPackages(projectId, 1, undefined);
        this.workPackageRequests.set(projectId, request);
        void request.finally(() => {
            if (this.workPackageRequests.get(projectId) === request) {
                this.workPackageRequests.delete(projectId);
            }
        });
        return request;
    }

    private async fetchProjectWorkPackages(
        projectId: number,
        offset: number,
        previous: LoadedPage<WorkPackage> | undefined
    ): Promise<LoadedPage<WorkPackage> | undefined> {
        if (!this.client) {
            return undefined;
        }
        const generation = this.generation;
        const result = await this.client.queryWorkPackages({
            filters: buildWorkPackageFilters({
                projectId,
                assigneeMe: this.preferences.isAssignedToMe(),
                status: this.preferences.getStatus()
            }),
            pageSize: previous?.pageSize ?? DEFAULT_PAGE_SIZE,
            offset
        });
        if (generation !== this.generation) {
            return this.workPackagesByProject.get(projectId);
        }
        const page = toLoadedPage(previous, result);
        this.workPackagesByProject.set(projectId, page);
        return page;
    }

    private async loadMoreProjectWorkPackages(projectId: number): Promise<void> {
        const existing = this.workPackagesByProject.get(projectId);
        if (!existing?.hasMore || this.workPackageRequests.has(projectId)) {
            return;
        }
        const request = this.fetchProjectWorkPackages(projectId, existing.page + 1, existing);
        this.workPackageRequests.set(projectId, request);
        try {
            const page = await request;
            if (page) {
                this._onDidChangeTreeData.fire(undefined);
            }
        } catch (error) {
            console.error('Error loading more work packages:', error);
            vscode.window.showErrorMessage(
                vscode.l10n.t('Error: {0}', error instanceof Error ? error.message : 'Unknown error')
            );
        } finally {
            if (this.workPackageRequests.get(projectId) === request) {
                this.workPackageRequests.delete(projectId);
            }
        }
    }
}

/**
 * Tree Data Provider for My Tasks view
 */
export class MyTasksTreeDataProvider implements vscode.TreeDataProvider<OpenProjectTreeItem> {
    private _onDidChangeTreeData: vscode.EventEmitter<OpenProjectTreeItem | undefined | null> =
        new vscode.EventEmitter<OpenProjectTreeItem | undefined | null>();
    readonly onDidChangeTreeData: vscode.Event<OpenProjectTreeItem | undefined | null> =
        this._onDidChangeTreeData.event;

    private readonly _onDidChangeDescription = new vscode.EventEmitter<string>();
    readonly onDidChangeDescription: vscode.Event<string> = this._onDidChangeDescription.event;

    private page: LoadedPage<WorkPackage> | undefined;
    private pageRequest: Promise<LoadedPage<WorkPackage> | undefined> | undefined;
    private loadingMore = false;
    private generation = 0;

    constructor(
        private client: OpenProjectClient | null,
        private readonly preferences: WorkPackageListPreferences
    ) {
        this.preferences.onDidChange(kind => {
            if (kind === 'status') {
                this.refresh();
            }
        });
    }

    /**
     * Update the API client
     */
    setClient(client: OpenProjectClient | null): void {
        this.client = client;
        this.refresh();
    }

    /**
     * Refresh the tree view. Drops loaded pages so the next read starts at page 1.
     */
    refresh(): void {
        this.generation++;
        this.page = undefined;
        this.pageRequest = undefined;
        this.loadingMore = false;
        this.publishDescription();
        this._onDidChangeTreeData.fire(undefined);
    }

    getViewDescription(): string {
        if (!this.page) {
            return this.preferences.describeMyTasks();
        }
        return this.preferences.describeMyTasks(this.page.items.length, this.page.total);
    }

    /**
     * Get tree item
     */
    getTreeItem(element: OpenProjectTreeItem): vscode.TreeItem {
        return element;
    }

    /**
     * Fetch the next page of tasks assigned to the current user.
     */
    async loadMore(): Promise<void> {
        const existing = this.page;
        if (!this.client || !existing?.hasMore || this.pageRequest || this.loadingMore) {
            return;
        }
        this.loadingMore = true;
        try {
            const page = await this.fetchPage(existing.page + 1, existing);
            if (page) {
                this._onDidChangeTreeData.fire(undefined);
            }
        } catch (error) {
            console.error('Error loading more tasks:', error);
            vscode.window.showErrorMessage(
                vscode.l10n.t('Error: {0}', error instanceof Error ? error.message : 'Unknown error')
            );
        } finally {
            this.loadingMore = false;
        }
    }

    /**
     * Get children of a tree item
     */
    async getChildren(element?: OpenProjectTreeItem): Promise<OpenProjectTreeItem[]> {
        if (!this.client) {
            return [
                new OpenProjectTreeItem(
                    vscode.l10n.t('Not configured. Click to configure.'),
                    'error',
                    vscode.TreeItemCollapsibleState.None,
                    undefined,
                    {
                        command: 'openproject.authenticate',
                        title: vscode.l10n.t('Configure OpenProject')
                    }
                )
            ];
        }

        if (element) {
            return [];
        }

        try {
            const page = await this.ensurePage();
            if (!page || page.items.length === 0) {
                return [
                    new OpenProjectTreeItem(
                        vscode.l10n.t('No tasks assigned to you'),
                        'error',
                        vscode.TreeItemCollapsibleState.None
                    )
                ];
            }

            const items = page.items.map(wp => {
                const item = new OpenProjectTreeItem(
                    wp.subject,
                    'workPackage',
                    vscode.TreeItemCollapsibleState.None,
                    wp,
                    {
                        command: 'openproject.viewActivities',
                        title: vscode.l10n.t('View Activities'),
                        arguments: [wp]
                    }
                );
                item.id = `wp-${wp.id}`;
                return item;
            });

            if (page.hasMore) {
                const loadMore = new OpenProjectTreeItem(
                    vscode.l10n.t('Load more ({0} of {1})', page.items.length, page.total),
                    'loadMore',
                    vscode.TreeItemCollapsibleState.None,
                    undefined,
                    {
                        command: 'openproject.loadMore',
                        title: vscode.l10n.t('Load more'),
                        arguments: [{ kind: 'myTasks' } satisfies LoadMoreScope]
                    }
                );
                loadMore.id = 'load-more-my-tasks';
                items.push(loadMore);
            }

            return items;
        } catch (error) {
            console.error('Error loading my tasks:', error);
            return [
                new OpenProjectTreeItem(
                    vscode.l10n.t('Error: {0}', error instanceof Error ? error.message : 'Unknown error'),
                    'error',
                    vscode.TreeItemCollapsibleState.None
                )
            ];
        }
    }

    private publishDescription(): void {
        this._onDidChangeDescription.fire(this.getViewDescription());
    }

    private ensurePage(): Promise<LoadedPage<WorkPackage> | undefined> {
        if (this.page) {
            return Promise.resolve(this.page);
        }
        if (!this.pageRequest) {
            const request = this.fetchPage(1, undefined);
            this.pageRequest = request;
            void request.finally(() => {
                if (this.pageRequest === request) {
                    this.pageRequest = undefined;
                }
            });
        }
        return this.pageRequest;
    }

    private async fetchPage(
        offset: number,
        previous: LoadedPage<WorkPackage> | undefined
    ): Promise<LoadedPage<WorkPackage> | undefined> {
        if (!this.client) {
            return undefined;
        }
        const generation = this.generation;
        const result = await this.client.queryWorkPackages({
            filters: buildWorkPackageFilters({
                assigneeMe: true,
                status: this.preferences.getStatus()
            }),
            pageSize: previous?.pageSize ?? DEFAULT_PAGE_SIZE,
            offset
        });
        if (generation !== this.generation) {
            return this.page;
        }
        this.page = toLoadedPage(previous, result);
        this.publishDescription();
        return this.page;
    }
}
