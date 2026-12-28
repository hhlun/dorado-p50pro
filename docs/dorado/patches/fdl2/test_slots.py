"""Run with python3 test_slots.py /path/to/u-boot. Only mocked C functions run."""
import sys, tempfile, subprocess
from pathlib import Path
root=Path(sys.argv[1])/'common/dloader'
cmd=(root/'dl_cmd_proc.c').read_text()
nand=(root/'dl_nand_operate.c').read_text()
def section(s,a,b):
 i=s.index(a)
 return s[i:s.index(b,i)]
handler=section(cmd,'int dl_cmd_write_start (','int dl_cmd_write_midst(')
start=section(nand,'OPERATE_STATUS dl_download_start(char','init:')
reset=section(start,' int ret;', ' printf("dl_download_start():')
pair=section(nand[nand.index('OPERATE_STATUS dl_download_start(char'):],' if(!strcmp(dl_stat.mtd.name,',' printf("fdl2_download_start:')
code=r"""
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#define MAX_PARTITION_NAME_SIZE 64
#define OPERATE_SUCCESS 0
#define debugf(...) ((void)0)
#define erase_rootflag(x) ((void)0)
#define prepare_buf_recv_raw_data(x) ((void)0)
#define _send_reply(x) ((void)0)
typedef char uchar,dl_packet_t;
struct {int root_flag;} root_stat;
int g_enable_raw_data_proc, calls, fail, errors;
struct state {struct {char name[64];} mtd;} dl_stat, backup_dl_stat;
char targets[2][64];
void _decode_packet_data(char *p,char *n,uint64_t *s,uint32_t *c){
 strcpy(n,p); *s=10;*c=0;
}
int dl_download_start(char *name,uint32_t size,uint32_t crc){
""" + reset + r"""
 strcpy(targets[calls++],name);
 if(fail)return 1;
 strcpy(dl_stat.mtd.name,name);
""" + pair + r"""
 return 0;
}
""" +handler+r"""
void test(char *name,char *prior,int reject,char *first,char *mirror){
 calls=0; fail=reject; strcpy(backup_dl_stat.mtd.name,prior);
 dl_cmd_write_start(name,NULL);
 int bad=calls!=(reject||!*mirror?1:2)||strcmp(targets[0],first)
   ||strcmp(backup_dl_stat.mtd.name,mirror)||(calls==2&&strcmp(targets[1],name));
 errors+=bad;
 printf("%s %s prior=%s reject=%d first=%s count=%d mirror=%s\n",
 bad?"FAIL":"PASS",name,prior,reject,targets[0],calls,backup_dl_stat.mtd.name);
}
int main(void){
 test("uboot","",0,"uboot","");
 test("uboot","ubootbak",0,"uboot","");
 test("uboot","trustosbak",1,"uboot","");
 test("ubootbak","smlbak",0,"ubootbak","");
 test("trustos","",0,"trustosbak","trustosbak");
 test("sml","",0,"smlbak","smlbak");
 return errors!=0;
}
"""
with tempfile.TemporaryDirectory() as t:
 p=Path(t)/'test.c'
 p.write_text(code)
 subprocess.run(['cc',str(p),'-o',t+'/test'],check=True)
 sys.exit(subprocess.run([t+'/test']).returncode)
