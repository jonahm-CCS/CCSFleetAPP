export const ISSUE_TYPES=['Speeding','Cellular device usage while driving','Unauthorized passengers','Misuse of company vehicle','Failure to maintain vehicle','Other'];
export const SEVERITIES={low:'Low · Green',medium:'Medium · Yellow',high:'High · Red'};
export function driverSafetyStatus(driverId,issues=[]){const open=issues.filter(i=>i.driverId===driverId&&i.status==='Open');return open.some(i=>i.severity==='high')?'red':open.some(i=>i.severity==='medium')?'yellow':'green';}
