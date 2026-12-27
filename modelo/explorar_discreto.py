"""Exploração exaustiva em tempo discreto (passo 1/2) do modelo mellow_uppaal.xml.

Não substitui o UPPAAL: verifica as mesmas consultas sobre a digitalização do
autômato com passo de meia unidade, suficiente para guardas estritas (x > c) e
invariantes não estritos (x <= c) com constantes inteiras. Serve para conferir
que o modelo foi escrito como pretendido antes de executá-lo no verificador.
Uso: python3 modelo/explorar_discreto.py [delta_tmax]
     delta_tmax (opcional, inteiro) soma-se a T_max; com -1, o script deve
     acusar violações de horizonte, o que confirma que o horizonte é justo.
A exploração usa uma reimplementação em Python do autômato do arquivo XML,
e não o próprio XML.
"""
import sys
from fractions import Fraction as Q

TA, TF, TE, DI, DA, DS, EPS, V = 3, 6, 20, 5, 7, 4, 1, 11
TMAX = TE + DI + DA + DS + 3 * EPS + (int(sys.argv[1]) if len(sys.argv) > 1 else 0)
H = Q(1, 2)
ABS = {"CONCLUIDO", "CANCELADO"}
ATIVOS = {"FINANCIADO", "EM_EXECUCAO", "ENTREGUE", "EM_DISPUTA"}

def inv(s, x0, xent, xd):
    return {"CRIADO": x0 <= TA + EPS, "ACEITO": x0 <= TF + EPS, "FINANCIADO": x0 <= TE + EPS,
            "EM_EXECUCAO": x0 <= TE + EPS, "ENTREGUE": xent <= DI + EPS,
            "EM_DISPUTA": xd <= DA + DS + EPS}.get(s, True)

def acoes(st):
    s, x0, xent, xd, B, pP, pC, liq, d = st
    r = []
    if s == "CRIADO":
        r.append(("ACEITO", x0, xent, xd, B, pP, pC, liq, d))
        if x0 > TA: r.append(("CANCELADO", x0, xent, xd, B, pP, pC, liq, d))
    elif s == "ACEITO":
        r.append(("FINANCIADO", x0, xent, xd, B + V, pP, pC, liq, d))
        if x0 > TF: r.append(("CANCELADO", x0, xent, xd, B, pP, pC, liq, d))
    elif s == "FINANCIADO":
        r.append(("EM_EXECUCAO", x0, xent, xd, B, pP, pC, liq, d))
        if x0 > TE: r.append(("EM_DISPUTA", x0, xent, 0, B, pP, pC, liq, d))
    elif s == "EM_EXECUCAO":
        r.append(("ENTREGUE", x0, 0, xd, B, pP, pC, liq, d))
        if x0 > TE: r.append(("EM_DISPUTA", x0, xent, 0, B, pP, pC, liq, d))
    elif s == "ENTREGUE":
        r.append(("CONCLUIDO", x0, xent, xd, B - V, pP + V, pC, liq + 1, d))
        r.append(("EM_DISPUTA", x0, xent, 0, B, pP, pC, liq, d))
        if xent > DI: r.append(("CONCLUIDO", x0, xent, xd, B - V, pP + V, pC, liq + 1, d))
    elif s == "EM_DISPUTA":
        # janelas exclusivas: principal em xd <= DA, substituto em DA < xd <= DA + DS,
        # divisão igual (sigma_7) em xd > DA + DS
        if xd <= DA:
            for val in range(V + 1):
                r.append(("CONCLUIDO", x0, xent, xd, B - V, pP + val, pC + V - val, liq + 1, 1))
        elif xd <= DA + DS:
            for val in range(V + 1):
                r.append(("CONCLUIDO", x0, xent, xd, B - V, pP + val, pC + V - val, liq + 1, 2))
        else:
            r.append(("CONCLUIDO", x0, xent, xd, B - V, pP + V // 2, pC + V - V // 2, liq + 1, 3))
    return r

ini = ("CRIADO", Q(0), Q(0), Q(0), 0, 0, 0, 0, 0)
vistos, pilha = {ini}, [ini]
viol = {"S1": 0, "S2": 0, "cancel": 0, "horizonte": 0, "bloqueio": 0, "divisao": 0}
pior_disputa_em_tmax = False
desfechos = set()
while pilha:
    st = pilha.pop()
    s, x0, xent, xd, B, pP, pC, liq, d = st
    F = V if s in ATIVOS else 0
    viol["S1"] += B != F
    viol["S2"] += not (liq <= 1 and pP + pC == V * liq)
    viol["cancel"] += s == "CANCELADO" and (pP or pC)
    viol["horizonte"] += s not in ABS and x0 > TMAX
    viol["divisao"] += d == 3 and not (pP == V // 2 and pC == V - V // 2)
    pior_disputa_em_tmax |= s == "EM_DISPUTA" and x0 == TMAX
    if s == "CONCLUIDO" and d:
        desfechos.add(d)
    succ = acoes(st)
    if s in ABS:
        continue  # absorvente: só o tempo passa; nada mais a verificar
    atraso = (s, x0 + H, xent + H, xd + H, B, pP, pC, liq, d)
    if inv(*atraso[:4]):
        succ.append(atraso)
    if not succ:
        viol["bloqueio"] += 1
    for n in succ:
        if inv(*n[:4]) and n not in vistos:
            vistos.add(n); pilha.append(n)

print(f"estados explorados: {len(vistos)}; T_max = {TMAX}")
print("violações:", viol)
print("EM_DISPUTA alcançável com x0 = T_max:", pior_disputa_em_tmax)
print("desfechos de EM_DISPUTA alcançados (1 principal, 2 substituto, 3 divisão igual):", sorted(desfechos))
# L1 (A<>): sem violação de horizonte e sem bloqueio fora dos absorventes, toda
# execução de tempo divergente deixa os estados transientes até T_max.
