type AppAPI = {
  onRefresh?: () => void;
  onConfigure?: () => void;
};

import type { ReactNode } from "react";
import type { RequestParams } from "@jetbrains/ring-ui-built/components/http/http";

/**
 * The host forwards these to Ring's alert service, whose `AlertType` is a string enum. The literals
 * are what widget code passes, and what the host accepts on the other side of the frame.
 */
type HostAlertType = "error" | "message" | "success" | "warning" | "loading";
type HostAlert = (message: ReactNode, type?: HostAlertType, timeout?: number) => void;

/**
 * What the host accepts for a request. `query` is loosened from Ring's `RequestParams` so this
 * interface stays assignable to the API client's own `HostAPI`, which types it as `unknown`.
 */
type HostRequestParams = Omit<RequestParams, "query" | "method"> & {
  method?: string;
  query?: unknown;
};

export interface HubService {
  id: string;
  applicationName: string;
  homeUrl: string;
}

interface BaseAPILayer {
  alert: HostAlert;
  enterModalMode: () => void;
  exitModalMode: () => void;
  collapse: () => void;
  reportWidgetSize: (size: { width: number; height: number }) => void;
  reportWidgetScroll?: (scroll: { yScrolled: boolean }) => void;
}

/*
 * This layer should allow plugin to call YT endpoints while being sure there is just ONE YouTrack instance
 */
export interface InstanceAwareAPILayer extends BaseAPILayer {
  fetchYouTrack: (
    relativeURL: string,
    requestParams: HostRequestParams,
  ) => Promise<unknown>;
}

/*
 * This layer allows plugin to communicate with own backend
 */
export interface PluginEndpointAPILayer extends InstanceAwareAPILayer {
  fetchApp: (
    relativeURL: string,
    requestParams: HostRequestParams & { scope?: boolean },
  ) => Promise<unknown>;
}

/*
 * This layer should repeat Custom Widgets API and be compatible with it.
 * It is needed to make it possible to use custom widgets as plugins with no or minimal changes.
 */
export interface CustomWidgetAPILayer extends PluginEndpointAPILayer {
  setTitle: (label: string, labelUrl: string) => void;
  setLoadingAnimationEnabled: (isEnabled: boolean) => void;

  enterConfigMode: () => void;
  exitConfigMode: () => void;

  setError: (e: Error) => void;
  clearError: () => void;

  readCache: () => Promise<unknown>;
  storeCache: (data: unknown) => Promise<void>;

  readConfig: () => Promise<unknown>;
  storeConfig: (config: unknown) => Promise<void>;

  downloadFile: (
    serviceID: string,
    relativeURL: string,
    requestParams: unknown,
    fileName?: string,
  ) => Promise<void>;
  fetchHub: (relativeURL: string, requestParams: RequestParams) => unknown;

  loadServices: (applicationName: string) => Promise<HubService[]>;

  alert: HostAlert;
  removeWidget: () => void;
}

export type HostAPI = PluginEndpointAPILayer;

type YTAppInterface = {
  locale: string;
  entity?: {
    id: string;
    type: "user" | "article" | "ticket" | "project" | "app";
  };
  /** YouTrack base URL, including the context path, e.g. `https://example.youtrack.cloud`. */
  baseUrl?: string;
  register: (appApi?: AppAPI) => Promise<HostAPI | CustomWidgetAPILayer>;
};

declare global {
  const YTApp: YTAppInterface;
}

declare module "*.module.css" {
  const classes: { [key: string]: string };
  export default classes;
}

