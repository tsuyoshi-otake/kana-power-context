// Small NHWC convolution kernel for the three fixed CNNs in engine.js.
// Input already includes the zero border. The caller supplies even output
// widths, a multiple of eight channels and row-major [ky,kx,ci,co] weights.
typedef float v4 __attribute__((vector_size(16), aligned(4)));

__attribute__((export_name("conv")))
void conv(const float *restrict src, const float *restrict weight,
          const float *restrict bias, float *restrict dst, int width,
          int ci, int co, int kernel, int stride, int out) {
    const v4 zero = {0,0,0,0};
    for (int y=0; y<out; y++) {
        for (int x=0; x<out; x+=2) {
            const float *patch = src + (y*width + x)*stride*ci;
            float *target = dst + (y*out + x)*co;
            for (int o=0; o<co; o+=8) {
                const v4 *b = (const v4 *)(bias+o);
                v4 a0=b[0], a1=b[1], b0=a0, b1=a1;
                const float *w = weight+o;
                for (int row=0; row<kernel; row++) {
                    const float *p = patch + row*width*ci;
                    const float *q = p+stride*ci;
                    for (int j=0; j<kernel*ci; j++, w+=co) {
                        const v4 *v = (const v4 *)w;
                        a0+=v[0]*p[j]; a1+=v[1]*p[j];
                        b0+=v[0]*q[j]; b1+=v[1]*q[j];
                    }
                }
                v4 *u=(v4 *)(target+o), *v=(v4 *)(target+o+co);
                u[0]=__builtin_wasm_max_f32x4(a0,zero); u[1]=__builtin_wasm_max_f32x4(a1,zero);
                v[0]=__builtin_wasm_max_f32x4(b0,zero); v[1]=__builtin_wasm_max_f32x4(b1,zero);
            }
        }
    }
}
