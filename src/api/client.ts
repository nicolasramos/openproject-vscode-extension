import axios, { AxiosInstance, AxiosError } from 'axios';
import {
    WorkPackage,
    Project,
    Status,
    Activity,
    HalCollection,
    WorkPackageFilter,
    WorkPackageUpdateRequest,
    ActivityCreateRequest,
    TimeEntry,
    TimeEntryActivity,
    CreateTimeEntryRequest,
    ApiError
} from './types';
import FormData from 'form-data';
import * as fs from 'fs';

/**
 * OpenProject API Client
 * Handles all communication with OpenProject API v3
 */
export class OpenProjectClient {
    private axiosInstance: AxiosInstance;
    private baseUrl: string;
    private apiToken: string;

    constructor(baseUrl: string, apiToken: string) {
        this.baseUrl = baseUrl.replace(/\/$/, ''); // Remove trailing slash
        this.apiToken = apiToken;

        // OpenProject uses Basic Auth with 'apikey' as username and the token as password
        const basicAuth = Buffer.from(`apikey:${this.apiToken}`).toString('base64');
        
        this.axiosInstance = axios.create({
            baseURL: `${this.baseUrl}/api/v3`,
            headers: {
                'Authorization': `Basic ${basicAuth}`,
                'Content-Type': 'application/json',
            },
            timeout: 30000, // 30 seconds
        });

        // Request interceptor for logging
        this.axiosInstance.interceptors.request.use(
            (config) => {
                console.log(`[OpenProject API] ${config.method?.toUpperCase()} ${config.url}`);
                return config;
            },
            (error) => {
                return Promise.reject(error);
            }
        );

        // Response interceptor for error handling
        this.axiosInstance.interceptors.response.use(
            (response) => response,
            (error: AxiosError<ApiError>) => {
                const apiError = error.response?.data;
                if (apiError && apiError._type === 'Error') {
                    console.error(`[OpenProject API Error] ${apiError.errorIdentifier}: ${apiError.message}`);
                    throw new Error(`OpenProject API: ${apiError.message}`);
                }
                throw error;
            }
        );
    }

    /**
     * Test connection to OpenProject
     */
    async testConnection(): Promise<boolean> {
        try {
            await this.axiosInstance.get('/');
            return true;
        } catch (error) {
            console.error('Connection test failed:', error);
            return false;
        }
    }

    async checkConnection(): Promise<boolean> {
        try {
            await this.axiosInstance.get('/users/me');
            return true;
        } catch {
            return false;
        }
    }

    /**
     * Get all projects
     */
    async getProjects(): Promise<Project[]> {
        const response = await this.axiosInstance.get<HalCollection<Project>>('/projects');
        return response.data._embedded.elements;
    }

    /**
     * Get a specific project by ID
     */
    async getProject(projectId: number): Promise<Project> {
        const response = await this.axiosInstance.get<Project>(`/projects/${projectId}`);
        return response.data;
    }

    /**
     * Get all statuses
     */
    async getStatuses(): Promise<Status[]> {
        const response = await this.axiosInstance.get<HalCollection<Status>>('/statuses');
        return response.data._embedded.elements;
    }

    /**
     * Get work packages with optional filters
     */
    async getWorkPackages(filters?: WorkPackageFilter): Promise<WorkPackage[]> {
        const params: Record<string, string> = {};

        if (filters) {
            params.filters = JSON.stringify([filters]);
        }

        const response = await this.axiosInstance.get<HalCollection<WorkPackage>>(
            '/work_packages',
            { params }
        );

        return response.data._embedded.elements;
    }

    /**
     * Get work packages for a specific project
     */
    async getProjectWorkPackages(projectId: number, assignedToMe: boolean = false): Promise<WorkPackage[]> {
        const filters: WorkPackageFilter = {
            project: {
                operator: '=',
                values: [projectId.toString()]
            }
        };

        if (assignedToMe) {
            filters.assignee = {
                operator: '=',
                values: ['me']
            };
        }

        return this.getWorkPackages(filters);
    }

    /**
     * Get work packages assigned to current user
     */
    async getMyWorkPackages(): Promise<WorkPackage[]> {
        const filters: WorkPackageFilter = {
            assignee: {
                operator: '=',
                values: ['me']
            }
        };

        return this.getWorkPackages(filters);
    }

    /**
     * Get a specific work package by ID
     */
    async getWorkPackage(workPackageId: number): Promise<WorkPackage> {
        const response = await this.axiosInstance.get<WorkPackage>(`/work_packages/${workPackageId}`);
        return response.data;
    }

    /**
     * Get activities for a work package
     */
    async getWorkPackageActivities(workPackageId: number): Promise<Activity[]> {
        const response = await this.axiosInstance.get<HalCollection<Activity>>(
            `/work_packages/${workPackageId}/activities`
        );
        return response.data._embedded.elements;
    }

    /**
     * Add a comment to a work package
     */
    async addComment(workPackageId: number, comment: string): Promise<Activity> {
        const requestBody: ActivityCreateRequest = {
            comment: {
                raw: comment
            }
        };

        const response = await this.axiosInstance.post<Activity>(
            `/work_packages/${workPackageId}/activities`,
            requestBody
        );

        return response.data;
    }

    /**
     * Update work package status
     */
    async updateWorkPackageStatus(
        workPackageId: number,
        statusId: number,
        lockVersion: number
    ): Promise<WorkPackage> {
        const requestBody: WorkPackageUpdateRequest = {
            lockVersion,
            _links: {
                status: {
                    href: `/api/v3/statuses/${statusId}`
                }
            }
        };

        const response = await this.axiosInstance.patch<WorkPackage>(
            `/work_packages/${workPackageId}`,
            requestBody
        );

        return response.data;
    }

    /**
     * Update work package (generic)
     */
    async updateWorkPackage(
        workPackageId: number,
        updateData: WorkPackageUpdateRequest
    ): Promise<WorkPackage> {
        const response = await this.axiosInstance.patch<WorkPackage>(
            `/work_packages/${workPackageId}`,
            updateData
        );

        return response.data;
    }

    /**
     * Get the web URL for a work package
     */
    getWorkPackageUrl(workPackageId: number): string {
        return `${this.baseUrl}/work_packages/${workPackageId}`;
    }

    /**
     * Get the web URL for a project
     */
    getProjectUrl(projectId: number): string {
        return `${this.baseUrl}/projects/${projectId}`;
    }

    /**
     * Get available time entry activities
     */
    async getTimeEntryActivities(): Promise<TimeEntryActivity[]> {
        try {
            const response = await this.axiosInstance.get<HalCollection<TimeEntryActivity>>(
                '/time_entries/activities'
            );
            return response.data._embedded?.elements || [];
        } catch (error) {
            if (axios.isAxiosError(error)) {
                throw new Error(`Failed to get time entry activities: ${error.message}`);
            }
            throw error;
        }
    }

    /**
     * Get users in a project
     */
    async getProjectUsers(projectId: number): Promise<import('./types').User[]> {
        const response = await this.axiosInstance.get<import('./types').HalCollection<import('./types').User>>(
            `/projects/${projectId}/users`
        );
        return response.data._embedded.elements;
    }

    /**
     * Create a new time entry
     */
    async createTimeEntry(request: CreateTimeEntryRequest): Promise<TimeEntry> {
        try {
            const response = await this.axiosInstance.post<TimeEntry>(
                '/time_entries',
                request
            );
            return response.data;
        } catch (error) {
            if (axios.isAxiosError(error)) {
                const message = error.response?.data?.message || error.message;
                throw new Error(`Failed to create time entry: ${message}`);
            }
            throw error;
        }
    }

    /**
     * Get time entries for a work package
     */
    async getTimeEntries(workPackageId: number): Promise<TimeEntry[]> {
        try {
            const filters = JSON.stringify([
                {
                    entity_type: {
                        operator: '=',
                        values: ['WorkPackage']
                    }
                },
                {
                    entity_id: {
                        operator: '=',
                        values: [workPackageId.toString()]
                    }
                }
            ]);

            const response = await this.axiosInstance.get<HalCollection<TimeEntry>>(
                '/time_entries',
                { params: { filters } }
            );
            return response.data._embedded?.elements || [];
        } catch (error) {
            if (axios.isAxiosError(error)) {
                throw new Error(`Failed to get time entries: ${error.message}`);
            }
            throw error;
        }
    }


    /**
     * Add an attachment to a work package
     */
    async addAttachment(workPackageId: number, filePath: string): Promise<any> {
        try {
            const fileName = filePath.split(/[/\\]/).pop() || 'file';
            
            const form = new FormData();
            form.append('metadata', JSON.stringify({
                fileName: fileName,
                contentType: 'application/octet-stream'
            }));
            form.append('file', fs.createReadStream(filePath));

            const response = await this.axiosInstance.post(
                `/work_packages/${workPackageId}/attachments`,
                form,
                {
                    headers: {
                        ...form.getHeaders()
                    }
                }
            );
            return response.data;
        } catch (error) {
            console.error('Failed to upload attachment:', error);
            throw error;
        }
    }

    /**
     * Fetch an image and return as base64 data URI
     */
    async fetchImageAsBase64(url: string): Promise<string> {
        try {
            const response = await this.axiosInstance.get(url, {
                responseType: 'arraybuffer'
            });
            const contentType = response.headers['content-type'];
            const buffer = Buffer.from(response.data);
            return `data:${contentType};base64,${buffer.toString('base64')}`;
        } catch (error) {
            console.error(`Failed to fetch image: ${url}`, error);
            throw error;
        }
    }
}
