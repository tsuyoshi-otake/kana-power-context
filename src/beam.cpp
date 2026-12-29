// Fit eight alternatives per group of ten weights, using the signed int64
// power table built by power.py. Only the winning bytes go in the model.
#include <algorithm>
#include <cmath>
#include <cstdint>

namespace {
constexpr int width = 8;
constexpr int banks = 6;
struct State {
    uint8_t seed[banks];
    float error[10];
};
}  // namespace

extern "C" int fit_banks(const float* table, const float* targets, const float* gain,
                         int count, int depth, uint8_t* result) {
    if (depth < 1 || depth > banks || count < 1) return -1;
    float basis[10][256], norm[256] = {};
    for (int k = 0; k < 10; ++k) {
        for (int j = 0; j < 256; ++j) {
            const float x = table[10 * j + k];
            basis[k][j] = x;
            norm[j] += x * x;
        }
    }
    #pragma omp parallel for schedule(static)
    for (int i = 0; i < count; ++i) {
        State current[width] = {}, next[width];
        std::copy_n(targets + 10 * i, 10, current[0].error);
        for (int z = 0; z < depth; ++z) {
            const float g = gain[z];
            const int keep = z == depth - 1 ? 1 : width;
            float best[width];
            int index[width] = {};
            std::fill_n(best, keep, INFINITY);
            for (int s = 0; s < (z ? width : 1); ++s) {
                const auto& v = current[s].error;
                float base = 0, dist[256];
                for (float x : v) base += x * x;
                #pragma omp simd
                for (int j = 0; j < 256; ++j) {
                    float dot = 0;
                    for (int k = 0; k < 10; ++k) dot += v[k] * basis[k][j];
                    dist[j] = base + g * (g * norm[j] - 2 * dot);
                }
                // Strict comparison keeps ties in parent and byte order.
                for (int j = 0; j < 256; ++j) {
                    if (dist[j] >= best[keep - 1]) continue;
                    int u = keep - 1;
                    while (u && dist[j] < best[u - 1]) {
                        best[u] = best[u - 1];
                        index[u] = index[u - 1];
                        --u;
                    }
                    best[u] = dist[j];
                    index[u] = s * 256 + j;
                }
            }
            for (int t = 0; t < keep; ++t) {
                const int j = index[t] % 256;
                next[t] = current[index[t] / 256];
                next[t].seed[z] = j;
                for (int k = 0; k < 10; ++k) next[t].error[k] -= g * basis[k][j];
            }
            std::copy_n(next, keep, current);
        }
        for (int z = 0; z < depth; ++z) result[z * count + i] = current[0].seed[z];
    }
    return 0;
}
