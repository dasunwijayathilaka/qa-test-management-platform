export type Role = 'admin' | 'qa_lead' | 'tester';

export interface SafeUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
}
