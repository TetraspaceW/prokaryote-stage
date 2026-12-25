#!/usr/bin/env bash
# Fetch Krissansen-Totton, Arney & Catling's (2018) published model code and port the three files run_kt2018.py needs
# to Python 3 (print statements, pylab -> numpy, scipy.integrate imported, options from the environment).
#   scripts/get_kt2018.sh <work dir>
set -euo pipefail
dir=${1:?work dir}; mkdir -p "$dir"; cd "$dir"
curl -sSL -o code.zip https://codeload.github.com/joshuakt/early-earth-carbon-cycle/zip/refs/heads/master
unzip -oq code.zip
cp early-earth-carbon-cycle-master/{model_functions_reformate.py,clim_model.py,thermodynamic_variables.py} .
sed -i 's/\r$//' *.py
sed -i -E 's/^(\s*)print "(.*)"\s*$/\1print("\2")/' model_functions_reformate.py
sed -i -E 's/^import pylab\s*$/import numpy as pylab/; s/^import scipy.stats\s*$/import scipy.stats\nimport scipy.integrate/' *.py
sed -i -E "s/options_array=numpy.load\('options_array.npy'\)/options_array=OPTIONS/" model_functions_reformate.py
sed -i -E 's/^(from clim_model import .*)$/\1\nimport os\nOPTIONS=[0, int(os.environ.get("KT_CARBCHEM","1")), int(os.environ.get("KT_METHANE","0"))]/' model_functions_reformate.py
echo "ported into $dir"
