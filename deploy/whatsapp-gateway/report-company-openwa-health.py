#!/usr/bin/env python3
"""Run on the actual Linux gateway host; never fabricates absent VPN metrics.
Env: OPENWA_MONITORING_URL, OPENWA_MONITORING_SECRET (dedicated >=32chars).
Optional OPENWA_VPN_PROBE_URL must be reachable only through the VPN. A probe
success means that configured path is reachable, not that every VPN peer works.
No shell commands, credentials or message contents are included in output.
"""
import json,os,shutil,time,urllib.request
from pathlib import Path

def cpu():
    p=Path('/proc/stat')
    if not p.exists():return None
    a=list(map(int,p.read_text().splitlines()[0].split()[1:]));time.sleep(0.25)
    b=list(map(int,p.read_text().splitlines()[0].split()[1:]));total=sum(b)-sum(a)
    return 100*(1-((b[3]+b[4])-(a[3]+a[4]))/total) if total>0 else None

def collect():
    resources={'disk_free_mb':shutil.disk_usage('/').free/1048576}
    p=Path('/proc/meminfo')
    if p.exists():
        data={line.split(':')[0]:int(line.split()[1]) for line in p.read_text().splitlines() if len(line.split())>=2}
        resources['ram_total_mb']=data['MemTotal']/1024
        resources['ram_mb']=(data['MemTotal']-data.get('MemAvailable',data.get('MemFree',0)))/1024
    usage=cpu()
    if usage is not None:resources['cpu_percent']=usage
    vpn='unknown';probe=os.environ.get('OPENWA_VPN_PROBE_URL')
    if probe:
        try:
            with urllib.request.urlopen(urllib.request.Request(probe,method='HEAD'),timeout=5) as r:vpn='up' if 200<=r.status<300 else 'down'
        except Exception:vpn='down'
    return {'vpn_state':vpn,'resources':resources}

if __name__=='__main__':
    url=os.environ['OPENWA_MONITORING_URL'];secret=os.environ['OPENWA_MONITORING_SECRET']
    if not url.startswith('https://') or len(secret)<32:raise SystemExit('HTTPS endpoint and dedicated monitoring secret required')
    req=urllib.request.Request(url,data=json.dumps(collect()).encode(),method='POST',headers={'Content-Type':'application/json','x-openwa-monitoring-secret':secret})
    try:
        with urllib.request.urlopen(req,timeout=10) as r:print('Telemetry submitted:',r.status)
    except Exception:raise SystemExit('Telemetry submission failed')
