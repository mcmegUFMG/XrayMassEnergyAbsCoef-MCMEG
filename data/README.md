# Estrutura de Dados — MCMEG Database

Esta pasta armazena os conjuntos de dados de coeficientes de interação de fótons para **Elemental Media** (15 elementos puros / nanopartículas) e **Tissues & Compounds** (Água e tecidos da ICRU Report 44), separados por grandeza física, biblioteca/origem e categoria.

## Estrutura de Pastas

```text
data/
├── README.md
├── mu_en_rho_NIST-and-MCMEG/          # Coeficiente de absorção de energia em massa (μ_en/ρ)
│   ├── NIST_SRD126/                   # Hubbell & Seltzer (1 keV – 20 MeV)
│   │   ├── elemental/                 # Fe_iron.csv ... Bi_bismuth.csv
│   │   └── tissues/                   # adipose_tissue.csv ... water.csv
│   └── sub-keV_MCMEG/                 # Simulações MCMEG (0.05 – 1.0 keV) [no .gitignore]
│       ├── elemental/
│       └── tissues/
│
└── mu_rho/                            # Coeficiente de atenuação em massa total (μ/ρ)
    ├── NIST_SRD126/                   # Hubbell & Seltzer (1 keV – 20 MeV)
    │   ├── elemental/
    │   └── tissues/
    ├── NIST_SRD66/                    # NIST X-Ray FFAST (~1–10 eV até 0.4–1 MeV, dependendo do elemento)
    │   ├── elemental/
    │   └── tissues/
    ├── EPRDATA14/                     # EPICS2014 / ENDF/B-VII.1
    │   ├── elemental/
    │   └── tissues/
    └── EPRDATA25/                     # ENDF/B-VIII.1
        ├── elemental/
        └── tissues/
```

## Formato Padrão do CSV (2 Colunas)

Cada arquivo `.csv` de $\mu_{\text{en}}/\rho$ de referência utiliza `energy_MeV` e `muen_rho_cm2_g`:

```csv
energy_MeV,muen_rho_cm2_g
1.00000E-03,4.639E+03
1.50000E-03,2.076E+03
2.00000E-03,1.125E+03
```

- `energy_MeV`: Energia do fóton em MeV (o site converte automaticamente entre **eV**, **keV** e **MeV** na interface).
- `muen_rho_cm2_g`: Coeficiente de absorção de energia em massa $\mu_{\text{en}}/\rho$ ($\text{cm}^2/\text{g}$).
