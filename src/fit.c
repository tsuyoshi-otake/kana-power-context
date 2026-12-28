#include <stdint.h>
void adjust(const float *h,const float *delta,float *res,const int64_t *active,int count,int d,int rows) {
 for(int j=0;j<d;j++){
  float a=h[j];
  float *v=res+j*rows*10;
  for(int k=0;k<count;k++){
   int r=active[k]*10;
   for(int i=r;i<r+10;i++)v[i]-=delta[i]*a;
  }
 }
}
