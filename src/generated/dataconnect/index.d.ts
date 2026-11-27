import { ConnectorConfig, DataConnect, QueryRef, QueryPromise, ExecuteQueryOptions } from 'firebase/data-connect';

export const connectorConfig: ConnectorConfig;

export type TimestampString = string;
export type UUIDString = string;
export type Int64String = string;
export type DateString = string;


export enum CommitteeRole {
  ADMIN = "ADMIN",
  PRESIDENT = "PRESIDENT",
  SECRETARY = "SECRETARY",
  TREASURER = "TREASURER",
  RESIDENT = "RESIDENT",
};



export interface MyProfileData {
  profiles: ({
    fullName: string;
  })[];
}

export interface MyRolesData {
  userRoles: ({
    role: CommitteeRole;
  })[];
}

export interface Profile_Key {
  id: UUIDString;
  __typename?: 'Profile_Key';
}

export interface UserRole_Key {
  id: UUIDString;
  __typename?: 'UserRole_Key';
}

interface MyRolesRef {
  /* Allow users to create refs without passing in DataConnect */
  (): QueryRef<MyRolesData, undefined>;
  /* Allow users to pass in custom DataConnect instances */
  (dc: DataConnect): QueryRef<MyRolesData, undefined>;
  operationName: string;
}
export const myRolesRef: MyRolesRef;

export function myRoles(options?: ExecuteQueryOptions): QueryPromise<MyRolesData, undefined>;
export function myRoles(dc: DataConnect, options?: ExecuteQueryOptions): QueryPromise<MyRolesData, undefined>;

interface MyProfileRef {
  /* Allow users to create refs without passing in DataConnect */
  (): QueryRef<MyProfileData, undefined>;
  /* Allow users to pass in custom DataConnect instances */
  (dc: DataConnect): QueryRef<MyProfileData, undefined>;
  operationName: string;
}
export const myProfileRef: MyProfileRef;

export function myProfile(options?: ExecuteQueryOptions): QueryPromise<MyProfileData, undefined>;
export function myProfile(dc: DataConnect, options?: ExecuteQueryOptions): QueryPromise<MyProfileData, undefined>;

