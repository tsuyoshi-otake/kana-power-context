// Training only. Each row is a DAG of labelled arcs sorted by destination.
// The reference is a line transcript; no character boundaries are required.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <limits>
#include <vector>

struct Arc {
    uint16_t from, to, label, original;
};
static_assert(sizeof(Arc) == 8);

// Levenshtein alignment on a graph. For equal edit counts, prefer the
// old recognizer's path, then its segmentation, over gratuitous recuts.
extern "C" int align_line(int n, int nodes, const Arc* edges,
                          int length, const int* text, float* gold) {
    const int step = length + 1;
    const int size = nodes * step;
    const int unit = n * 4 + 5;
    constexpr int64_t inf = std::numeric_limits<int64_t>::max() / 2;
    std::vector<int64_t> best(size, inf);
    std::vector<int> prev(size, -1), used(size, -1);
    best[0] = 0;
    int i = 0;
    for (int v = 0; v < nodes; ++v) {
        auto improve = [&](int j, int p, int cost, int arc) {
            const int64_t s = best[p] + cost;
            const int t = v * step + j;
            if (s < best[t]) {
                best[t] = s;
                prev[t] = p;
                used[t] = arc;
            }
        };
        for (; i < n && edges[i].to == v; ++i) {
            const Arc a = edges[i];
            const int fee = a.original == 2 ? 0 : a.original ? 1 : 3;
            for (int j = 0; j <= length; ++j) {
                const int p = a.from * step + j;
                improve(j, p, fee + (a.label ? unit : 0), i);
                if (j < length && a.label)
                    improve(j + 1, p, fee + (text[j] != a.label ? unit : 0), i);
            }
        }
        for (int j = 1; j <= length; ++j) improve(j, v * step + j - 1, unit, -1);
    }
    if (best.back() >= inf) return -1;
    for (int p = size - 1; p > 0; p = prev[p])
        if (used[p] >= 0) gold[used[p]] = 1;
    return best.back() / unit;
}

static inline double add(double a, double b) {
    const double hi = std::max(a, b), lo = std::min(a, b);
    return hi - lo > 26 ? hi : hi + std::log1p(std::exp(lo - hi));
}

// Globally normalized semi-Markov loss. The derivative of log Z with
// respect to each arc's potential is its marginal on complete paths.
extern "C" double path_gradient(int count, const int* lengths, const Arc* edges,
                                const float* z, const float* gold, float* grad) {
    double loss = 0;
    int start = 0;
    std::vector<double> alpha, beta;
    for (int row = 0; row < count; ++row) {
        const int stop = start + lengths[row];
        const int last = edges[stop - 1].to;
        alpha.assign(last + 1, -1e30);
        beta.assign(last + 1, -1e30);
        alpha[0] = beta[last] = 0;
        for (int k = start; k < stop; ++k) {
            const auto& a = edges[k];
            alpha[a.to] = add(alpha[a.to], alpha[a.from] + z[k]);
        }
        const double norm = alpha[last];
        loss += norm;
        for (int k = stop - 1; k >= start; --k) {
            const auto& a = edges[k];
            const double suffix = z[k] + beta[a.to];
            beta[a.from] = add(beta[a.from], suffix);
            grad[k] = float(std::exp(alpha[a.from] + suffix - norm)) - gold[k];
            loss -= z[k] * gold[k];
        }
        start = stop;
    }
    return loss;
}
