.intel_syntax noprefix
.text
# Linux x86-64 System V ABI.
# void powers64(int64_t *table)
# Store 256 x 10 signed words. imul keeps exactly the low 64 bits.
.globl powers64
.type powers64,@function
powers64:
    xor ecx,ecx
.Lbase:
    mov rax,rcx
    .rept 9
    imul rax,rcx
    .endr
    .rept 10
    imul rax,rcx
    mov [rdi],rax
    add rdi,8
    .endr
    inc ecx
    cmp ecx,256
    jb .Lbase
    ret
.size powers64,.-powers64

# void expand10(uint8_t *bank, float *gain, float *out, float *tab, size_t n, size_t nb)
# tab = powers64 converted to float32, multiplied by 2^-63.
.globl expand10
.type expand10,@function
expand10:
    push r9
    push rsi
    xor r10d,r10d
.Lgroup:
    vxorps ymm0,ymm0,ymm0
    vxorps xmm1,xmm1,xmm1
    mov r11,r10
    xor eax,eax
.Lpass:
    movzx eax,BYTE PTR [rdi+r11]
    lea rax,[rax+rax*4]
    lea rax,[rcx+rax*8]
    vmovups ymm3,[rax]
    vmovq xmm4,QWORD PTR [rax+32]
    vbroadcastss ymm2,DWORD PTR [rsi]
    vmulps ymm3,ymm3,ymm2
    vmulps xmm4,xmm4,xmm2
    vaddps ymm0,ymm0,ymm3
    vaddps xmm1,xmm1,xmm4
    add r11,r8
    add rsi,4
    dec r9
    jnz .Lpass
    vmovups [rdx],ymm0
    vmovq QWORD PTR [rdx+32],xmm1
    add rdx,40
    inc r10
    cmp r10,r8
    je .Lend
    # restore pass count and gain pointer
    mov r9,[rsp+8]
    mov rsi,[rsp]
    jmp .Lgroup
.Lend:
    add rsp,16
    vzeroupper
    ret
.size expand10,.-expand10

# void score10(uint8_t *seed, double *x, double *out, double *tab, size_t dim, size_t groups)
# Raw projection. Computes 10 scores at once. No output biases, gains or dense weights.
.globl score10
.type score10,@function
score10:
.Lout:
    vxorpd ymm0,ymm0,ymm0
    vxorpd ymm1,ymm1,ymm1
    vxorpd xmm2,xmm2,xmm2
    xor r10d,r10d
.Ldot:
    movzx eax,BYTE PTR [rdi+r10]
    imul rax,rax,80
    vbroadcastsd ymm3,QWORD PTR [rsi+r10*8]
    vmulpd ymm4,ymm3,[rcx+rax]
    vmulpd ymm5,ymm3,[rcx+rax+32]
    vmulpd xmm6,xmm3,[rcx+rax+64]
    vaddpd ymm0,ymm0,ymm4
    vaddpd ymm1,ymm1,ymm5
    vaddpd xmm2,xmm2,xmm6
    inc r10
    cmp r10,r8
    jb .Ldot
    vmovupd [rdx],ymm0
    vmovupd [rdx+32],ymm1
    vmovupd [rdx+64],xmm2
    add rdi,r8
    add rdx,80
    dec r9
    jnz .Lout
    vzeroupper
    ret
.size score10,.-score10
.section .note.GNU-stack,"",@progbits
