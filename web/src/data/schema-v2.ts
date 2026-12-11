import type { ForecastDataset, ForecastPoint, Station } from './types';
export type SourceKind='DEMO'|'MODEL'|'OBSERVED';
export type SiteRole='demo_site'|'candidate_site'|'observed_station'|'mobile_sensor';
export type LabStatus='demonstration'|'computed'|'observed';
export interface LabSite extends Station {
 site_role:SiteRole; installed:boolean; deployable:boolean; deployment_cost:number|null;
 source:SourceKind; status:LabStatus;
}
/** Reserved numerical interfaces. V5 does not infer calibrated uncertainty from these tags. */
export interface LabForecastPoint extends ForecastPoint {
 source:SourceKind; status:LabStatus;
 member_id?:string;
 quantiles?:{q10:number;q50:number;q90:number};
 ensembleMembers?:Array<{member_id:string;pm25:number}>;
}
export interface LabDataset extends ForecastDataset {
 protocol_version:'2.0';
 meta:ForecastDataset['meta']&{source_kind:SourceKind;uncertainty_kind:'stress_scenario'|'none'|'ensemble'|'calibrated_quantiles';observed_until:string|null;status:LabStatus};
 stations:LabSite[];
 forecast:LabForecastPoint[];
}
export const siteRoleLabel:Record<SiteRole,string>={demo_site:'示例点',candidate_site:'候选节点',observed_station:'已有感知点',mobile_sensor:'移动感知'};
